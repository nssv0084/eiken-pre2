import type { Item, Settings } from "../../../../shared/types";
import { selectItems, shuffle } from "./select";
import type { QuestionState } from "./srs";

// 枠の数を過去問とAI問題に分ける。半々で奇数なら過去問を1問多くする
export function splitSlot(count: number, settings: Pick<Settings, "pastRatio" | "pre2plusShare">) {
  const past = Math.min(count, Math.round(count * settings.pastRatio));
  const pre2plus = Math.floor(past * settings.pre2plusShare + 1e-9);
  return { past, pre2plus, ai: count - past };
}

// 1つの枠の問題を、過去問（準2級・準2級プラス）とAI問題から選ぶ。足りない側はもう片方で埋める
export function selectMixed(params: {
  items: Item[];
  states: Map<string, QuestionState>;
  cycle: number;
  count: number;
  exclude: Set<string>;
  settings: Pick<Settings, "pastRatio" | "pre2plusShare">;
  random?: () => number;
}): Item[] {
  const { items, count, settings, random = Math.random } = params;
  const target = splitSlot(count, settings);
  const used = new Set(params.exclude);
  const pick = (pool: Item[], n: number) => {
    if (n <= 0) return [];
    const chosen = selectItems({ ...params, items: pool, count: n, exclude: used });
    chosen.forEach((i) => used.add(i.id));
    return chosen;
  };

  const plusPool = items.filter((i) => i.source === "past" && i.past?.examGrade === "pre2plus");
  const pre2Pool = items.filter((i) => i.source === "past" && i.past?.examGrade !== "pre2plus");
  const aiPool = items.filter((i) => i.source !== "past");

  const plus = pick(plusPool, target.pre2plus);
  const pre2 = pick(pre2Pool, target.past - plus.length);
  const past = [...plus, ...pre2, ...pick(plusPool, target.past - plus.length - pre2.length)];
  const ai = pick(aiPool, count - past.length);
  const fill = count - past.length - ai.length;
  const extra = [...pick(pre2Pool, fill), ...pick(plusPool, fill)].slice(0, fill);
  // 並び順で出どころが分からないように混ぜる
  return shuffle([...past, ...extra, ...ai], random);
}
