import { describe, expect, it } from "vitest";
import type { Item } from "../../shared/types";
import { GenerateRequest, resolveExplanationDrafts } from "../src/admin";
import {
  applyDrafts,
  buildPastExplanationPrompt,
  hasExplanationDraft,
  needsPastExplanation,
  PAST_EXPLANATION_SYSTEM,
  PAST_EXPLANATION_TIME_LIMIT_MS,
  pastExplanationJobNote,
} from "../src/lib/generation/past-explanations";
import { canBeExemplar } from "../src/lib/items";
import { EXPLANATION_RULES, GENERATION_SYSTEM } from "../src/lib/generation/prompts";
import { toPublicItem } from "../src/lib/study/session";

// 本物の過去問の文は使わない（NFR-08）
const pastItem = (o: Partial<Item> = {}): Item => ({
  id: "past-pre2-2099-1-21",
  grade: "pre2",
  type: "cloze",
  status: "approved",
  title: "A Walk",
  passage: "One ( 1 ) day.\n\nThen ( 2 ).",
  questions: [
    { id: "past-pre2-2099-1-21:0", stem: "( 1 )", choices: ["sunny", "loud", "empty", "late"], answerIndex: 0, explanation: "" },
    { id: "past-pre2-2099-1-21:1", stem: "( 2 )", choices: ["it rained", "he ran", "she sang", "we ate"], answerIndex: 2, explanation: "" },
  ],
  source: "past",
  past: { examGrade: "pre2", examId: "2099-1", examDate: "2099-06-01", section: "3", numbers: [21, 22] },
  createdAt: "2099-07-01T00:00:00Z",
  updatedAt: "2099-07-01T00:00:00Z",
  ...o,
});
const withDrafts = () => applyDrafts(pastItem(), { explanations: ["解説1", "解説2"], concern: "" }) as Item;

describe("過去問の解説の生成", () => {
  it("[GEN-18] 解説も下書きもない過去問だけを選ぶ", () => {
    expect(needsPastExplanation(pastItem())).toBe(true);
    expect(needsPastExplanation(withDrafts())).toBe(false);
    expect(needsPastExplanation({ ...pastItem(), source: "ai" })).toBe(false);
    const explained = pastItem({ questions: pastItem().questions.map((q) => ({ ...q, explanation: "済み" })) });
    expect(needsPastExplanation(explained)).toBe(false);
  });

  it("[GEN-18] 作った解説は下書きにし、解説の欄はまだ空のまま", () => {
    const item = withDrafts();
    expect(item.questions.map((q) => q.explanationDraft)).toEqual(["解説1", "解説2"]);
    expect(item.questions.every((q) => q.explanation === "")).toBe(true);
    expect(hasExplanationDraft(item)).toBe(true);
  });

  it("[GEN-18] 解説の数が設問と違う・空の解説がある応答は使わない", () => {
    expect(applyDrafts(pastItem(), { explanations: ["1つだけ"], concern: "" })).toMatch("設問の数");
    expect(applyDrafts(pastItem(), { explanations: ["解説1", " "], concern: "" })).toMatch("空の解説");
  });

  it("[GEN-18] AIからの注意は講師に見せるために残す", () => {
    const item = applyDrafts(pastItem(), { explanations: ["a", "b"], concern: "正解が2つあるように見える" }) as Item;
    expect(item.explanationNote).toBe("正解が2つあるように見える");
  });

  it("[GEN-18] 指示には公式の正解を入れ、解説の書き方はAI問題と同じものを使う", () => {
    const prompt = buildPastExplanationPrompt(pastItem());
    expect(prompt).toContain("正解: sunny");
    expect(prompt).toContain("正解: she sang");
    expect(PAST_EXPLANATION_SYSTEM).toContain(EXPLANATION_RULES);
    expect(GENERATION_SYSTEM).toContain(EXPLANATION_RULES);
  });

  it("[GEN-18] 形式と題数だけで生成を始められる（長文の内容一致でもジャンルは選ばない）", () => {
    for (const type of ["vocab", "conversation", "cloze", "reading"] as const) {
      expect(GenerateRequest.safeParse({ kind: "past-explanations", type, count: 30 }).success).toBe(true);
    }
    expect(GenerateRequest.safeParse({ kind: "past-explanations", type: "reading", count: 31 }).success).toBe(false);
    // 問題の生成では、これまでどおりジャンルが要る
    expect(GenerateRequest.safeParse({ type: "reading", count: 1 }).success).toBe(false);
  });

  it("[GEN-18] 12分を過ぎて止めたときと、題が足りなかったときは、生成の履歴に一言出す", () => {
    expect(pastExplanationJobNote({ requested: 30, targets: 30, started: 30, timedOut: false })).toBeUndefined();
    expect(pastExplanationJobNote({ requested: 30, targets: 8, started: 8, timedOut: false })).toBe("解説のない過去問は8題でした");
    expect(pastExplanationJobNote({ requested: 30, targets: 30, started: 21, timedOut: true })).toMatch("21題で止めました");
    expect(PAST_EXPLANATION_TIME_LIMIT_MS).toBeLessThan(15 * 60 * 1000);
  });

  it("[GEN-08] 過去問は見本にできない（見本はAI問題の生成の指示に入るため）", () => {
    expect(canBeExemplar(pastItem())).toBe(false);
    expect(canBeExemplar({ source: "ai" })).toBe(true);
  });

  it("[GEN-17] 確認前の下書きは生徒に渡す問題に含めない", () => {
    const pub = toPublicItem(withDrafts());
    expect(JSON.stringify(pub)).not.toContain("解説1");
  });
});

describe("[GEN-19] 解説の下書きの確認", () => {
  it("直した文で付けると、解説に入って「AIによる解説」になり、下書きは消える", () => {
    const item = resolveExplanationDrafts(withDrafts(), { explanations: ["直した解説1", "解説2"] });
    expect(item.questions.map((q) => [q.explanation, q.explanationByAi, q.explanationDraft])).toEqual([
      ["直した解説1", true, undefined],
      ["解説2", true, undefined],
    ]);
    expect(needsPastExplanation(item)).toBe(false);
  });

  it("破棄すると下書きが消え、次の生成でまた選ばれる", () => {
    const item = resolveExplanationDrafts(withDrafts(), { discardExplanations: true });
    expect(hasExplanationDraft(item)).toBe(false);
    expect(needsPastExplanation(item)).toBe(true);
  });

  it("設問すべての解説がそろっていない・下書きがないときは付けない", () => {
    expect(() => resolveExplanationDrafts(withDrafts(), { explanations: ["1つだけ"] })).toThrow("設問すべて");
    expect(() => resolveExplanationDrafts(pastItem(), { explanations: ["a", "b"] })).toThrow("下書きがありません");
  });
});
