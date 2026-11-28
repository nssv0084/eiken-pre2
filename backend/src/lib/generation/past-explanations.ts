import { z } from "zod";
import type { GenerateJob, Item } from "../../../../shared/types";
import { callStructured, ClaudeOutputError } from "../claude";
import { getItem, listItems, putItem } from "../items";
import { updateJob } from "../jobs";
import { getSettings } from "../settings";
import { getUsageSummary } from "../usage";
import { EXPLANATION_RULES } from "./prompts";

const CONCURRENCY = 3;
// 生成の Lambda は15分で打ち切られるので、12分を過ぎたら新しい題に取りかからない
export const PAST_EXPLANATION_TIME_LIMIT_MS = 12 * 60 * 1000;

export const PastExplanationSchema = z.object({
  explanations: z.array(z.string()).describe("設問ごとの日本語の解説。設問と同じ数・同じ順"),
  concern: z.string().describe("正解が公式のものと合わないように見えるなど、講師に伝えたい点。なければ空文字"),
});

export const PAST_EXPLANATION_SYSTEM = `あなたは英検準2級の筆記試験（リーディング）の問題に、日本語の解説を書く英語教育の専門家です。
日本の中学生・高校生が自宅で解く学習アプリで、解き終えた後に読む解説として使われます。

## ルール
- 問題は英検の過去問で、正解は公式に発表されたものです。正解を変えずに、その正解になる根拠を説明する。
- 正解が誤りに見える、または正解が2つ以上あるように見える場合も、解説は公式の正解に沿って書き、気になる点を concern に書く。
${EXPLANATION_RULES}
- 会話文は、根拠になる前後の発言を英文で引用し、日本語訳を添える。
- 内容一致の問題は、正解の選択肢が本文のどの表現の言い換えかを示す。
- 問題文や本文をそのまま長く書き写さない。引用は根拠になる1〜2文にとどめる。`;

export function buildPastExplanationPrompt(item: Item): string {
  const parts = ["次の問題の各設問に解説を書き、explanations に設問の順に入れてください。", ""];
  if (item.title) parts.push(`タイトル: ${item.title}`);
  if (item.passage) parts.push(`本文:\n${item.passage}`, "");
  item.questions.forEach((q, i) => {
    parts.push(`設問${i + 1}: ${q.stem}`);
    q.choices.forEach((c) => parts.push(`  - ${c}`));
    parts.push(`  正解: ${q.choices[q.answerIndex]}`);
  });
  return parts.join("\n");
}

// 解説のない過去問のうち、確認待ちの下書きもないもの
export const needsPastExplanation = (item: Item) =>
  item.source === "past" && item.questions.some((q) => !q.explanation) && !item.questions.some((q) => q.explanationDraft);

export const hasExplanationDraft = (item: Item) => item.questions.some((q) => q.explanationDraft);

// 生成結果を下書きとして付ける。形が合わなければ理由を返す
export function applyDrafts(item: Item, out: z.infer<typeof PastExplanationSchema>): Item | string {
  if (out.explanations.length !== item.questions.length) return `解説の数が設問の数（${item.questions.length}）と違います`;
  if (out.explanations.some((e) => e.trim() === "")) return "空の解説があります";
  return {
    ...item,
    questions: item.questions.map((q, i) => ({ ...q, explanationDraft: out.explanations[i].trim() })),
    explanationNote: out.concern.trim() || undefined,
    updatedAt: new Date().toISOString(),
  };
}

// 生成の履歴に出す一言。題が足りなかった・時間で止めたときだけ返す
export function pastExplanationJobNote(p: { requested: number; targets: number; started: number; timedOut: boolean }): string | undefined {
  if (p.timedOut) return `時間の都合で${p.started}題で止めました。続きはもう一度作ってください`;
  if (p.targets < p.requested) return `解説のない過去問は${p.targets}題でした`;
  return undefined;
}

export async function runPastExplanationJob(job: GenerateJob): Promise<void> {
  const settings = await getSettings();
  const counts = { approved: 0, review: 0, rejected: 0, usd: 0 };
  const targets = (await listItems(job.grade, job.type, "approved", 1000)).filter(needsPastExplanation).slice(0, job.count);
  const deadline = Date.now() + PAST_EXPLANATION_TIME_LIMIT_MS;
  let timedOut = false;

  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      if (Date.now() > deadline) {
        timedOut = true;
        return;
      }
      const target = targets[next++];
      const usage = await getUsageSummary(settings);
      if (!usage.canGenerate) throw new Error(`API 使用額が予算の上限（${usage.stopAtJpy}円）に達したため停止しました`);
      try {
        const res = await callStructured({
          model: settings.generationModel,
          effort: "medium",
          system: PAST_EXPLANATION_SYSTEM,
          user: buildPastExplanationPrompt(target),
          schema: PastExplanationSchema,
          purpose: "past-explanation",
          jobId: job.id,
        });
        counts.usd += res.usd;
        // 生成している間に講師が変えた内容を消さないよう、最新を読み直してから付ける
        const latest = await getItem(target.id);
        const updated = latest && needsPastExplanation(latest) ? applyDrafts(latest, res.data) : "生成中にほかの変更がありました";
        if (typeof updated === "string") {
          console.warn("past explanation rejected", target.id, updated);
          counts.rejected++;
        } else {
          await putItem(updated);
          counts.approved++;
        }
      } catch (e) {
        if (!(e instanceof ClaudeOutputError)) throw e;
        console.warn("past explanation output rejected", target.id, e.message);
        counts.rejected++;
      }
      await updateJob(job.id, counts);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
    const note = pastExplanationJobNote({ requested: job.count, targets: targets.length, started: next, timedOut });
    await updateJob(job.id, { ...counts, status: "done", ...(note ? { error: note } : {}) });
  } catch (e) {
    console.error(e);
    await updateJob(job.id, { ...counts, status: "error", error: (e as Error).message });
  }
}
