import { CURRICULUM_DAYS, completedDays, getDayPlan } from "./curriculum";
import { splitSlot } from "./mix";
import { DEFAULT_SETTINGS, type CurriculumProgress, type Grade, type Item, type QuestionType } from "./types";

// 1回の生成ジョブで作れる上限（Lambda の15分以内に収まる量）
export const MAX_PER_JOB: Record<QuestionType, number> = { vocab: 30, conversation: 15, cloze: 5, reading: 5 };
// 長い会話は1題に設問が2つあるので、長文と同じく少なめ
export const MAX_DIALOGUE_PER_JOB = 5;

// 見通しの単位。会話文は短い会話（conversation）と長い会話（dialogue）に分ける
export type ForecastKey = QuestionType | "dialogue";
export const FORECAST_KEYS: ForecastKey[] = ["vocab", "conversation", "dialogue", "cloze", "reading"];
const maxPerJob = (key: ForecastKey) => (key === "dialogue" ? MAX_DIALOGUE_PER_JOB : MAX_PER_JOB[key]);

// 出題前の無効化や報告で減る分の余裕
const BUFFER_PERCENT = 10;

export interface TypeForecast {
  type: ForecastKey;
  // AI問題（手入力を含む）の出題できる数
  deliverable: number;
  // 基準の生徒がまだ出されていない過去問の数（STK-19）
  past: number;
  // 毎日1日分ずつ進めたとき、在庫で足りる日数。現在の周の終わりまで足りるなら null
  daysLeft: number | null;
  // 現在の周の終わりまでに足りない数
  shortage: number;
  suggested: number;
  runs: number;
  warn: boolean;
}

export interface Forecast {
  lead: CurriculumProgress;
  // 2周目以降は前の周の問題の再利用を見込まない（実際の不足はこれより少ない）
  upperBound: boolean;
  items: TypeForecast[];
}

// 通算の日数（0始まり）の1日分の枠のうち、その見通しの単位に当たるものの数。復習は在庫を使わないので含めない
function slotCounts(grade: Grade, dayIndex: number, key: ForecastKey): number[] {
  return getDayPlan(grade, (dayIndex % CURRICULUM_DAYS) + 1)
    .slots.filter((slot) => (slot.genre === "dialogue" ? "dialogue" : slot.type) === key)
    .map((slot) => slot.count);
}

// 基準の生徒について、まだ出されていない問題の数（解答の記録から数える）
export interface RemainingStock {
  ai: Record<ForecastKey, number>;
  past: Record<ForecastKey, number>;
}

const forecastKeyOf = (item: Pick<Item, "type" | "genre">): ForecastKey =>
  item.type === "conversation" && item.genre === "dialogue" ? "dialogue" : item.type;

// 承認済みの問題から、AI問題の在庫と、基準の生徒がまだ出されていない問題の数を数える
export function countStock(approved: Item[], seenItemIds: Set<string>): { deliverable: Record<ForecastKey, number>; remaining: RemainingStock } {
  const zero = () => ({ vocab: 0, conversation: 0, dialogue: 0, cloze: 0, reading: 0 });
  const deliverable = zero();
  const remaining = { ai: zero(), past: zero() };
  // 出題できる問題は承認済みだけ（STK-06）
  for (const item of approved.filter((i) => i.status === "approved")) {
    const key = forecastKeyOf(item);
    const isPast = item.source === "past";
    if (!isPast) deliverable[key]++;
    if (!seenItemIds.has(item.id)) remaining[isPast ? "past" : "ai"][key]++;
  }
  return { deliverable, remaining };
}

export function buildForecast(params: {
  grade: Grade;
  deliverable: Record<ForecastKey, number>;
  // 渡したときは、過去問も入れて見通す（STK-19）。渡さなければ、これまでの日の出題数を在庫から引く
  remaining?: RemainingStock;
  pastRatio?: number;
  progresses: CurriculumProgress[];
  alertDays: number;
}): Forecast | null {
  const { grade, deliverable, remaining, pastRatio = DEFAULT_SETTINGS.pastRatio, progresses, alertDays } = params;
  if (progresses.length === 0) return null;

  const lead = progresses.reduce((a, b) => (completedDays(b) > completedDays(a) ? b : a));
  const done = completedDays(lead);
  const cycleEnd = lead.cycle * CURRICULUM_DAYS;

  const items = FORECAST_KEYS.map((type): TypeForecast => {
    let ai: number;
    if (remaining) {
      ai = remaining.ai[type];
    } else {
      let used = 0;
      for (let d = 0; d < done; d++) used += slotCounts(grade, d, type).reduce((a, b) => a + b, 0);
      ai = Math.max(0, deliverable[type] - used);
    }
    let past = remaining?.past[type] ?? 0;

    // 枠ごとに、過去問を比率の分だけ先に使い、残りをAI問題で、AI問題が足りなければ過去問で埋める（CUR-09・CUR-10）
    let shortage = 0;
    let firstShortDay: number | undefined;
    for (let d = done; d < cycleEnd; d++) {
      for (const count of slotCounts(grade, d, type)) {
        const fromPast = Math.min(past, splitSlot(count, { pastRatio, pre2plusShare: 0 }).past);
        past -= fromPast;
        const fromAi = Math.min(ai, count - fromPast);
        ai -= fromAi;
        const fill = Math.min(past, count - fromPast - fromAi);
        past -= fill;
        const unmet = count - fromPast - fromAi - fill;
        shortage += unmet;
        if (unmet > 0 && firstShortDay === undefined) firstShortDay = d;
      }
    }
    const suggested = shortage === 0 ? 0 : Math.ceil((shortage * (100 + BUFFER_PERCENT)) / 100);
    const daysLeft = firstShortDay === undefined ? null : firstShortDay - done;
    return {
      type,
      deliverable: deliverable[type],
      past: remaining?.past[type] ?? 0,
      daysLeft,
      shortage,
      suggested,
      runs: Math.ceil(suggested / maxPerJob(type)),
      warn: daysLeft !== null && daysLeft < alertDays,
    };
  });

  return { lead, upperBound: lead.cycle >= 2, items };
}
