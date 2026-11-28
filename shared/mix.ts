import type { Settings } from "./types";

// 枠の数を過去問とAI問題に分ける。半々で奇数なら過去問を1問多くする（CUR-09・CUR-13）
export function splitSlot(count: number, settings: Pick<Settings, "pastRatio" | "pre2plusShare">) {
  const past = Math.min(count, Math.round(count * settings.pastRatio));
  const pre2plus = Math.floor(past * settings.pre2plusShare + 1e-9);
  return { past, pre2plus, ai: count - past };
}
