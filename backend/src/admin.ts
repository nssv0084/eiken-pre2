import { randomUUID } from "node:crypto";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { z } from "zod";
import { buildForecast, deliverableCount, MAX_DIALOGUE_PER_JOB, MAX_PER_JOB, type ForecastKey } from "../../shared/stock";
import { MAX_PAST_EXPLANATIONS_PER_JOB, QUESTION_TYPES, type Item, type ItemStatus, type QuestionType } from "../../shared/types";
import type { Caller } from "./lib/auth";
import { hasExplanationDraft, needsPastExplanation } from "./lib/generation/past-explanations";
import { HttpError, parseBody } from "./lib/http";
import {
  CALIBRATION_TARGET,
  canBeExemplar,
  countItems,
  countItemsWithGenre,
  countPastItems,
  getItem,
  getTeacherApprovedCount,
  incrementTeacherApproved,
  ITEM_STATUSES,
  listItems,
  putItem,
  setExemplar,
} from "./lib/items";
import { createJob, listJobs, type GenerateJob } from "./lib/jobs";
import { ESTIMATED_USD_PER_EXPLANATION, ESTIMATED_USD_PER_ITEM } from "./lib/pricing";
import { listProfiles } from "./lib/profiles";
import { getSettings } from "./lib/settings";
import { getUsageSummary } from "./lib/usage";

const lambda = new LambdaClient({});

export const GenerateRequest = z
  .object({
    kind: z.enum(["questions", "past-explanations"]).optional(),
    type: z.enum(QUESTION_TYPES),
    count: z.number().int().min(1),
    genre: z.enum(["email", "explanation", "dialogue"]).optional(),
    topic: z.string().trim().max(50).optional(),
  })
  .refine(
    (r) =>
      r.count <=
      (r.kind === "past-explanations"
        ? MAX_PAST_EXPLANATIONS_PER_JOB
        : r.type === "conversation" && r.genre === "dialogue"
          ? MAX_DIALOGUE_PER_JOB
          : MAX_PER_JOB[r.type]),
    { message: "1回に作れる数を超えています" },
  )
  // 過去問の解説はジャンルを選ばない（解説のない過去問をジャンルを問わず選ぶ）
  .refine((r) => r.kind === "past-explanations" || r.type !== "reading" || r.genre === "email" || r.genre === "explanation", {
    message: "長文の内容一致はジャンルを選んでください",
  })
  .refine((r) => r.genre !== "dialogue" || r.type === "conversation", { message: "長い会話は会話文でだけ選べます" });

export async function getStock() {
  const entries = await Promise.all(
    QUESTION_TYPES.flatMap((type) =>
      ITEM_STATUSES.map(async (status) => ({ type, status, count: await countItems("pre2", type, status) })),
    ),
  );
  const stock = Object.fromEntries(QUESTION_TYPES.map((t) => [t, {} as Record<ItemStatus, number>]));
  for (const e of entries) stock[e.type][e.status] = e.count;
  const calibration = Object.fromEntries(
    await Promise.all(
      QUESTION_TYPES.map(async (t) => [
        t,
        { approved: await getTeacherApprovedCount("pre2", t), target: CALIBRATION_TARGET[t] },
      ]),
    ),
  );
  const [students, settings, dialogue, pastCounts, pastDialogue] = await Promise.all([
    listProfiles("student"),
    getSettings(),
    countItemsWithGenre("pre2", "conversation", "approved", "dialogue"),
    Promise.all(QUESTION_TYPES.map((t) => countPastItems("pre2", t))),
    countPastItems("pre2", "conversation", "dialogue"),
  ]);
  const past = Object.fromEntries(QUESTION_TYPES.map((t, i) => [t, pastCounts[i]])) as Record<ForecastKey, number>;
  // 会話文の承認済みは短い会話と長い会話の合計なので、分けて見通す
  past.dialogue = pastDialogue;
  past.conversation -= pastDialogue;
  const deliverable = Object.fromEntries(QUESTION_TYPES.map((t) => [t, deliverableCount(stock[t])])) as Record<ForecastKey, number>;
  deliverable.dialogue = dialogue;
  deliverable.conversation -= dialogue;
  // 見通しはAI問題で計算する（STK-19）
  for (const k of Object.keys(deliverable) as ForecastKey[]) deliverable[k] -= past[k];
  const forecast = buildForecast({
    grade: "pre2",
    deliverable,
    past,
    progresses: students.map((s) => s.progress),
    alertDays: settings.stockAlertDays,
  });
  return { stock, calibration, forecast };
}

const ReviewRequest = z.object({
  status: z.enum(["approved", "disabled"]).optional(),
  exemplar: z.boolean().optional(),
  // 過去問の解説の下書きを付ける（講師が直した文を含む）か、破棄する（GEN-19）
  explanations: z.array(z.string().trim().min(1).max(2000)).optional(),
  discardExplanations: z.boolean().optional(),
});

// 解説の下書きを付ける・破棄する。付けたものは「AIによる解説」として出す
export function resolveExplanationDrafts(item: Item, req: { explanations?: string[]; discardExplanations?: boolean }): Item {
  if (req.discardExplanations) {
    return { ...item, explanationNote: undefined, questions: item.questions.map(({ explanationDraft: _d, ...q }) => q) };
  }
  if (!req.explanations) return item;
  if (item.source !== "past" || !hasExplanationDraft(item)) throw new HttpError(400, "解説の下書きがありません");
  if (req.explanations.length !== item.questions.length) throw new HttpError(400, "設問すべての解説を送ってください");
  return {
    ...item,
    explanationNote: undefined,
    questions: item.questions.map(({ explanationDraft: _d, ...q }, i) => ({ ...q, explanation: req.explanations![i], explanationByAi: true })),
  };
}

export async function reviewItem(caller: Caller, event: APIGatewayProxyEventV2WithJWTAuthorizer) {
  const id = event.pathParameters?.id ?? "";
  const parsed = ReviewRequest.safeParse(parseBody(event.body, event.isBase64Encoded));
  if (!parsed.success) throw new HttpError(400, "入力が正しくありません");
  const req = parsed.data;

  const item = await getItem(id);
  if (!item) throw new HttpError(404, "問題が見つかりません");

  const status = req.status ?? item.status;
  const exemplar = status === "disabled" ? false : (req.exemplar ?? item.exemplar ?? false);
  if (exemplar && status !== "approved") throw new HttpError(400, "見本にできるのは承認した問題だけです");
  if (exemplar && !canBeExemplar(item)) throw new HttpError(400, "過去問は見本にできません");

  const updated = {
    ...resolveExplanationDrafts(item, req),
    status,
    exemplar,
    reviewedBy: caller.username,
    reviewedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await putItem(updated);
  // 講師の承認数はAI問題の難しさの基準合わせに使うので、過去問は数えない
  if (status === "approved" && !item.reviewedBy && item.source !== "past") await incrementTeacherApproved(item.grade, item.type);
  if (exemplar !== (item.exemplar ?? false)) await setExemplar(updated, exemplar);
  return { item: updated };
}

export async function getItems(event: APIGatewayProxyEventV2WithJWTAuthorizer) {
  const q = event.queryStringParameters ?? {};
  const type = z.enum(QUESTION_TYPES).safeParse(q.type);
  // 過去問の解説の確認待ち（GEN-19）。過去問は出題中のまま下書きを持つので、出題中から絞り込む
  if (type.success && q.status === "explanation") {
    return { items: (await listItems("pre2", type.data, "approved", 1000)).filter(hasExplanationDraft).slice(0, 50) };
  }
  const status = z.enum(ITEM_STATUSES as [ItemStatus, ...ItemStatus[]]).safeParse(q.status);
  if (!type.success || !status.success) throw new HttpError(400, "type と status を指定してください");
  return { items: await listItems("pre2", type.data, status.data, 50) };
}

export async function startGeneration(caller: Caller, event: APIGatewayProxyEventV2WithJWTAuthorizer) {
  const parsed = GenerateRequest.safeParse(parseBody(event.body, event.isBase64Encoded));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "入力が正しくありません");
  const req = parsed.data;

  const usage = await getUsageSummary(await getSettings());
  if (!usage.canGenerate) throw new HttpError(409, `API 使用額が予算の上限（${usage.stopAtJpy}円）に達しています`);

  const now = new Date().toISOString();
  const explaining = req.kind === "past-explanations";
  const job: GenerateJob = {
    id: randomUUID(),
    kind: explaining ? "past-explanations" : undefined,
    grade: "pre2",
    type: req.type,
    genre: !explaining && (req.type === "reading" || (req.type === "conversation" && req.genre === "dialogue")) ? req.genre : undefined,
    topic: explaining ? undefined : req.topic || undefined,
    count: req.count,
    status: "queued",
    approved: 0,
    review: 0,
    rejected: 0,
    usd: 0,
    requestedBy: caller.username,
    createdAt: now,
    updatedAt: now,
  };
  await createJob(job);
  await lambda.send(
    new InvokeCommand({
      FunctionName: process.env.GENERATOR_FN_NAME,
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ jobId: job.id })),
    }),
  );
  return { job };
}

export async function getJobs() {
  return { jobs: await listJobs(20) };
}

// 形式ごとの、解説のない過去問と確認待ちの下書きの題数（GEN-18）
async function pastExplanationCounts() {
  const lists = await Promise.all(QUESTION_TYPES.map((t) => listItems("pre2", t, "approved", 1000)));
  return Object.fromEntries(
    QUESTION_TYPES.map((t, i) => [
      t,
      { missing: lists[i].filter(needsPastExplanation).length, drafted: lists[i].filter((it) => it.source === "past" && hasExplanationDraft(it)).length },
    ]),
  ) as Record<QuestionType, { missing: number; drafted: number }>;
}

export async function getUsage() {
  const settings = await getSettings();
  return {
    pastExplanations: await pastExplanationCounts(),
    estimatedUsdPerExplanation: ESTIMATED_USD_PER_EXPLANATION,
    maxPastExplanationsPerJob: MAX_PAST_EXPLANATIONS_PER_JOB,
    usage: await getUsageSummary(settings),
    usdJpy: settings.usdJpy,
    estimatedUsdPerItem: ESTIMATED_USD_PER_ITEM,
    maxPerJob: MAX_PER_JOB,
    maxDialoguePerJob: MAX_DIALOGUE_PER_JOB,
    models: { generation: settings.generationModel, verification: settings.verificationModel },
  };
}
