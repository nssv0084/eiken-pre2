import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "../../shared/types";
import { Items } from "../src/pages/admin/Items";

const api = vi.fn();
vi.mock("../src/api", () => ({ api: (...args: unknown[]) => api(...args) }));

// 本物の過去問の文は使わない（NFR-08）
const draftItem = (no: number): Item => ({
  id: `past-pre2-2099-1-${no}`,
  grade: "pre2",
  type: "vocab",
  status: "approved",
  questions: [{ id: `past-pre2-2099-1-${no}:0`, stem: `Stem ${no} ( ).`, choices: ["a", "b", "c", "d"], answerIndex: 0, explanation: "", explanationDraft: `下書き${no}` }],
  source: "past",
  past: { examGrade: "pre2", examId: "2099-1", examDate: "2099-06-01", section: "1", numbers: [no] },
  createdAt: "2099-07-01T00:00:00Z",
  updatedAt: "2099-07-01T00:00:00Z",
});

const attached = (item: Item, text: string): Item => ({
  ...item,
  questions: item.questions.map((q) => ({ ...q, explanation: text, explanationByAi: true, explanationDraft: undefined })),
});

async function openDrafts(items: Item[]) {
  api.mockImplementation(async (method: string, path: string, body?: { explanations: string[] }) => {
    if (method === "GET") return { items };
    const item = items.find((i) => path.endsWith(i.id))!;
    return { item: attached(item, body!.explanations[0]) };
  });
  render(<Items />);
  fireEvent.change(await screen.findByDisplayValue("確認待ち"), { target: { value: "explanation" } });
  await screen.findByText("Stem 1 ( ).");
}

describe("[GEN-19] 過去問の解説をまとめて付ける", () => {
  beforeEach(() => {
    api.mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("表示中の下書きをそのまま付け、直している途中の題は残す", async () => {
    await openDrafts([draftItem(1), draftItem(2), draftItem(3)]);
    fireEvent.change(screen.getByDisplayValue("下書き2"), { target: { value: "直している途中" } });
    expect(screen.getByText("確認待ちの下書き 3題（うち直している途中 1題）")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "表示中の2題をまとめて付ける" }));
    await screen.findByText(/2題に解説を付けました。/);

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("直している途中の1題は付けません"));
    const puts = api.mock.calls.filter(([m]) => m === "PUT");
    expect(puts).toEqual([
      ["PUT", "/admin/items/past-pre2-2099-1-1", { explanations: ["下書き1"] }],
      ["PUT", "/admin/items/past-pre2-2099-1-3", { explanations: ["下書き3"] }],
    ]);
    expect(screen.getByDisplayValue("直している途中")).toBeInTheDocument();
  });

  it("確かめる画面で取り消したら、何も付けない", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    await openDrafts([draftItem(1)]);
    fireEvent.click(screen.getByRole("button", { name: "表示中の1題をまとめて付ける" }));
    expect(api.mock.calls.filter(([m]) => m === "PUT")).toEqual([]);
  });

  it("付けられなかった題があっても、ほかの題は付けて、失敗した題を伝える", async () => {
    await openDrafts([draftItem(1), draftItem(2)]);
    const ok = api.getMockImplementation()!;
    api.mockImplementation(async (method: string, path: string, body?: unknown) => {
      if (method === "PUT" && path.endsWith("-1")) throw new Error("通信エラー");
      return ok(method, path, body);
    });
    fireEvent.click(screen.getByRole("button", { name: "表示中の2題をまとめて付ける" }));
    await waitFor(() => expect(screen.getByText(/1題に解説を付けました。/)).toBeInTheDocument());
    expect(screen.getByText(/付けられなかった題 過去問 準2級 2099年度第1回 大問1 \(1\): 通信エラー/)).toBeInTheDocument();
  });
});
