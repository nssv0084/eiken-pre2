import { CURRICULUM_DAYS, completedDays, getDayPlan } from "./curriculum";
import { type CurriculumProgress, type Grade, type ItemStatus, type QuestionType } from "./types";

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
  // AI問題（手入力を含む）の出題できる数。見通しはこの数で計算する
  deliverable: number;
  // 出題できる過去問の数（表示だけ。出し終えた後はAI問題で埋めるので見通しには入れない）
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

export const deliverableCount = (counts: Partial<Record<ItemStatus, number>>): number => counts.approved ?? 0;

// 通算の日数（0始まり）の1日分で、形式ごとに必要な数。復習は在庫を使わないので含めない
function dayDemand(grade: Grade, dayIndex: number): Record<ForecastKey, number> {
  const demand = { vocab: 0, conversation: 0, dialogue: 0, cloze: 0, reading: 0 };
  for (const slot of getDayPlan(grade, (dayIndex % CURRICULUM_DAYS) + 1).slots) {
    demand[slot.genre === "dialogue" ? "dialogue" : slot.type] += slot.count;
  }
  return demand;
}

export function buildForecast(params: {
  grade: Grade;
  deliverable: Record<ForecastKey, number>;
  past?: Record<ForecastKey, number>;
  progresses: CurriculumProgress[];
  alertDays: number;
}): Forecast | null {
  const { grade, deliverable, past, progresses, alertDays } = params;
  if (progresses.length === 0) return null;

  const lead = progresses.reduce((a, b) => (completedDays(b) > completedDays(a) ? b : a));
  const done = completedDays(lead);
  const cycleEnd = lead.cycle * CURRICULUM_DAYS;

  const items = FORECAST_KEYS.map((type): TypeForecast => {
    let used = 0;
    for (let d = 0; d < done; d++) used += dayDemand(grade, d)[type];
    const remaining = Math.max(0, deliverable[type] - used);

    let cumulative = 0;
    let firstShortDay: number | undefined;
    for (let d = done; d < cycleEnd; d++) {
      cumulative += dayDemand(grade, d)[type];
      if (firstShortDay === undefined && cumulative > remaining) firstShortDay = d;
    }
    const shortage = Math.max(0, cumulative - remaining);
    const suggested = shortage === 0 ? 0 : Math.ceil((shortage * (100 + BUFFER_PERCENT)) / 100);
    const daysLeft = firstShortDay === undefined ? null : firstShortDay - done;
    return {
      type,
      deliverable: deliverable[type],
      past: past?.[type] ?? 0,
      daysLeft,
      shortage,
      suggested,
      runs: Math.ceil(suggested / maxPerJob(type)),
      warn: daysLeft !== null && daysLeft < alertDays,
    };
  });

  return { lead, upperBound: lead.cycle >= 2, items };
}
