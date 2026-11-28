import { describe, expect, it } from "vitest";
import { splitSlot } from "../../shared/mix";
import { buildForecast, countStock } from "../../shared/stock";
import { DEFAULT_SETTINGS, sourceLabel, type Item, type UserProfile } from "../../shared/types";
import { convertPastExam, mergeReimport, PastExamFile } from "../src/lib/past-exams";
import { selectMixed } from "../src/lib/study/mix";
import { selectItems } from "../src/lib/study/select";
import type { QuestionState } from "../src/lib/study/srs";
import { statsBySource } from "../src/lib/study/summary";

// 本物の過去問の文は使わない（NFR-08）。形だけ同じにした作りものの1回分
const q = (no: number, o: Record<string, unknown>) => ({
  question_no: no,
  passage_id: null,
  passage_title: null,
  passage_text: null,
  question_text: "( ) に入るものを選びなさい。",
  choices: ["alpha", "bravo", "charlie", "delta"],
  answer: 2,
  answer_source: "official",
  ...o,
});
const sampleExam = {
  exam_id: "2099-1",
  title: "テスト用",
  grade: "pre-2",
  exam_date: "2099-06-01",
  reading: [
    q(1, { section: "1", section_type: "vocabulary", question_text: "A: Is it far?\nB: No, it is (   ) the corner." }),
    q(16, { section: "2", section_type: "conversation", passage_id: "S2-16", passage_text: "A: Hello.\nB: ( 16 ), thanks." }),
    q(19, { section: "2", section_type: "conversation", passage_id: "S2-19", passage_text: "A: x ( 19 ).\nB: y.\nA: z ( 20 )." }),
    q(20, { section: "2", section_type: "conversation", passage_id: "S2-19", passage_text: "A: x ( 19 ).\nB: y.\nA: z ( 20 )." }),
    q(21, { section: "3", section_type: "cloze_passage", passage_id: "S3", passage_title: "A Walk", passage_text: "One ( 21 ) day.\n\nThen ( 22 )." }),
    q(22, { section: "3", section_type: "cloze_passage", passage_id: "S3", passage_title: "A Walk", passage_text: "One ( 21 ) day.\n\nThen ( 22 )." }),
    q(23, { section: "4A", section_type: "email_reading", passage_id: "S4A", passage_title: "Hi", passage_text: "From: a\nTo: b", question_text: "Why did she write?" }),
  ],
  writing: [{ question_no: 5 }],
  listening: [{ question_no: 1 }],
};
const convert = (exam: unknown = sampleExam) => convertPastExam(PastExamFile.parse(exam), "2099-07-01T00:00:00Z");

describe("過去問の取り込み", () => {
  it("[GEN-13][GEN-14] 回ごとのJSONから筆記だけを出題単位に変える", () => {
    const { items, errors } = convert();
    expect(errors).toEqual([]);
    expect(items.map((i) => [i.type, i.genre, i.questions.length])).toEqual([
      ["vocab", undefined, 1],
      ["conversation", undefined, 1],
      ["conversation", "dialogue", 2],
      ["cloze", undefined, 2],
      ["reading", "email", 1],
    ]);
  });

  it("[GEN-14] 空所をアプリの形に直す（語彙・短い会話は ( )、長文と長い会話は ( 1 ) から振り直す）", () => {
    const [vocab, short, dialogue, cloze] = convert().items;
    expect(vocab.questions[0].stem).toContain("it is ( ) the corner");
    expect(short.questions[0].stem).toBe("A: Hello.\nB: ( ), thanks.");
    expect(short.passage).toBeUndefined();
    expect(dialogue.passage).toBe("A: x ( 1 ).\nB: y.\nA: z ( 2 ).");
    expect(cloze.passage).toBe("One ( 1 ) day.\n\nThen ( 2 ).");
    expect(cloze.questions.map((x) => x.stem)).toEqual(["( 1 )", "( 2 )"]);
  });

  it("[GEN-15][GEN-16] 出どころ・級・回・大問・問題番号と正解を記録し、承認済みにする", () => {
    const dialogue = convert().items[2];
    expect(dialogue).toMatchObject({
      id: "past-pre2-2099-1-19",
      source: "past",
      status: "approved",
      past: { examGrade: "pre2", examId: "2099-1", examDate: "2099-06-01", section: "2", numbers: [19, 20] },
    });
    expect(dialogue.questions[0]).toMatchObject({ id: "past-pre2-2099-1-19:0", answerIndex: 1, explanation: "" });
  });

  it("[GEN-16] 形式の崩れた問題は取り込まず、理由を返す", () => {
    const broken = {
      ...sampleExam,
      reading: [
        q(2, { section: "1", section_type: "vocabulary", choices: ["a", "b", "c"] }),
        q(3, { section: "1", section_type: "vocabulary", answer: 5 }),
        q(21, { section: "3", section_type: "cloze_passage", passage_id: "S3", passage_text: "no blanks" }),
        q(9, { section: "9", section_type: "unknown" }),
      ],
    };
    const { items, errors } = convert(broken);
    expect(items).toEqual([]);
    expect(errors).toHaveLength(4);
  });

  it("[GEN-16] 取り込み直しても、講師の解説・報告・無効化は残す", () => {
    const fresh = convert().items[0];
    const existing: Item = {
      ...fresh,
      status: "disabled",
      createdAt: "2099-06-02T00:00:00Z",
      questions: [{ ...fresh.questions[0], explanation: "確認済みの解説" }],
      reports: [{ by: "s", reason: "other", questionId: fresh.questions[0].id, at: "x" }],
    };
    const merged = mergeReimport(existing, fresh);
    expect(merged).toMatchObject({ status: "disabled", createdAt: "2099-06-02T00:00:00Z" });
    expect(merged.questions[0].explanation).toBe("確認済みの解説");
    expect(merged.reports).toHaveLength(1);
    expect(mergeReimport(undefined, fresh)).toBe(fresh);
  });

  it("[GEN-13] 準2級プラスは級を分けて記録する", () => {
    const { items } = convert({ ...sampleExam, grade: "pre-2-plus" });
    expect(items[0]).toMatchObject({ id: "past-pre2plus-2099-1-1", grade: "pre2", past: { examGrade: "pre2plus" } });
  });
});

describe("[CUR-14] 出どころのラベル", () => {
  it("過去問は級・回・大問・問題番号、AI問題は「AI問題」", () => {
    const dialogue = convert().items[2];
    expect(sourceLabel(dialogue, 1)).toBe("過去問 準2級 2099年度第1回 大問2 (20)");
    expect(sourceLabel({ source: "ai" }, 0)).toBe("AI問題");
  });
});

// 出題の選び方のテスト用。id の頭で出どころを決める（p=準2級の過去問、x=準2級プラスの過去問、a=AI問題）
const mk = (id: string): Item =>
  ({
    id,
    questions: [{ id: `${id}:0` }],
    source: id.startsWith("a") ? "ai" : "past",
    past: id.startsWith("a") ? undefined : { examGrade: id.startsWith("x") ? "pre2plus" : "pre2" },
  }) as unknown as Item;
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => mk(`${prefix}${i}`));
const countBy = (items: Item[]) => ({
  pre2: items.filter((i) => i.id.startsWith("p")).length,
  plus: items.filter((i) => i.id.startsWith("x")).length,
  ai: items.filter((i) => i.id.startsWith("a")).length,
});
const mix = (items: Item[], count: number, settings = DEFAULT_SETTINGS, states = new Map<string, QuestionState>()) =>
  selectMixed({ items, states, cycle: 1, count, exclude: new Set(), settings, random: () => 0 });

describe("過去問とAI問題の混ぜ方", () => {
  it("[CUR-09] 半々で出し、奇数のときは過去問を1問多くする", () => {
    const noPlus = { ...DEFAULT_SETTINGS, pre2plusShare: 0 };
    expect(countBy(mix([...many("p", 20), ...many("a", 20)], 10, noPlus))).toEqual({ pre2: 5, plus: 0, ai: 5 });
    expect(countBy(mix([...many("p", 20), ...many("a", 20)], 7, noPlus))).toEqual({ pre2: 4, plus: 0, ai: 3 });
    expect(splitSlot(15, DEFAULT_SETTINGS)).toMatchObject({ past: 8, ai: 7 });
    expect(splitSlot(1, DEFAULT_SETTINGS)).toMatchObject({ past: 1, ai: 0 });
  });

  it("[CUR-10] 片方が足りなければもう片方で埋め、過去問がなければAI問題だけで出す", () => {
    const noPlus = { ...DEFAULT_SETTINGS, pre2plusShare: 0 };
    expect(countBy(mix([...many("p", 2), ...many("a", 20)], 10, noPlus))).toEqual({ pre2: 2, plus: 0, ai: 8 });
    expect(countBy(mix([...many("p", 20), ...many("a", 1)], 10, noPlus))).toEqual({ pre2: 9, plus: 0, ai: 1 });
    expect(countBy(mix(many("a", 20), 10, noPlus))).toEqual({ pre2: 0, plus: 0, ai: 10 });
  });

  it("[CUR-11] 比率を設定で変えられる", () => {
    const s = { ...DEFAULT_SETTINGS, pastRatio: 0.7, pre2plusShare: 0 };
    expect(countBy(mix([...many("p", 20), ...many("a", 20)], 10, s))).toEqual({ pre2: 7, plus: 0, ai: 3 });
  });

  it("[CUR-13] 過去問の枠の3割（切り捨て）を準2級プラスにし、足りなければ準2級で埋める", () => {
    const pool = [...many("p", 20), ...many("x", 20), ...many("a", 20)];
    expect(countBy(mix(pool, 10))).toEqual({ pre2: 4, plus: 1, ai: 5 });
    expect(countBy(mix([...many("p", 20), ...many("a", 20)], 10))).toEqual({ pre2: 5, plus: 0, ai: 5 });
    // 準2級の過去問が足りないときは、準2級プラスで埋めてからAI問題
    expect(countBy(mix([...many("p", 1), ...many("x", 20), ...many("a", 20)], 10))).toEqual({ pre2: 1, plus: 4, ai: 5 });
  });

  it("[CUR-12] 一度出した過去問は新しい問題として出さないが、前の周に間違えた過去問は2周目に出す", () => {
    const state = (id: string, wrong: number[]): [string, QuestionState] => [
      `${id}:0`,
      { questionId: `${id}:0`, itemId: id, type: "vocab", attempts: 1, correctCount: 0, correctStreak: 0, lastResult: false, lastAnsweredAt: "2099-01-01", lastCycle: 1, wrongCycles: wrong },
    ];
    const states = new Map([state("p0", []), state("p1", [1]), state("a0", [])]);
    const items = [mk("p0"), mk("p1"), mk("a0")];
    expect(selectItems({ items, states, cycle: 1, count: 3 }).map((i) => i.id)).toEqual(["a0"]);
    expect(selectItems({ items, states, cycle: 2, count: 3 }).map((i) => i.id)).toEqual(["p1", "a0"]);
  });
});

describe("[DSH-05] 出どころ別の正答率", () => {
  it("AI問題は全体から過去問の分を引いて出す", () => {
    const profile = {
      stats: { vocab: { total: 20, correct: 16 }, conversation: { total: 0, correct: 0 }, cloze: { total: 0, correct: 0 }, reading: { total: 0, correct: 0 } },
      past_vocab_total: 10,
      past_vocab_correct: 7,
    } as unknown as UserProfile;
    const s = statsBySource(profile);
    expect(s.vocab).toEqual({ past: { total: 10, correct: 7 }, ai: { total: 10, correct: 9 } });
    expect(s.cloze).toEqual({ past: { total: 0, correct: 0 }, ai: { total: 0, correct: 0 } });
  });
});

describe("[STK-19] 在庫の見通しに過去問を入れる", () => {
  const zero = { vocab: 0, conversation: 0, dialogue: 0, cloze: 0, reading: 0 };
  const vocabForecast = (ai: number, past: number, day = 1) =>
    buildForecast({
      grade: "pre2",
      deliverable: { ...zero, vocab: ai },
      remaining: { ai: { ...zero, vocab: ai }, past: { ...zero, vocab: past } },
      progresses: [{ cycle: 1, day }],
      alertDays: 7,
    })!.items.find((i) => i.type === "vocab")!;

  it("過去問を毎日の枠の半分に使う分、AI問題が長くもつ", () => {
    // 1〜10日目は語彙15問（過去問8・AI問題7）。AI問題30・過去問45なら、5日目は過去問で埋めて、6日目で足りなくなる
    expect(vocabForecast(30, 45)).toMatchObject({ deliverable: 30, past: 45, daysLeft: 5, shortage: 339 - 75 });
    // 過去問を入れないと2日分しかもたない
    expect(vocabForecast(30, 0).daysLeft).toBe(2);
  });

  it("AI問題がなくなっても、まだ出していない過去問で埋める（CUR-10）", () => {
    expect(vocabForecast(0, 45).daysLeft).toBe(3);
  });

  it("基準の生徒がすでに出された問題は数えず、長い会話は会話文と分けて数える", () => {
    const item = (id: string, o: Partial<Item>) => ({ id, type: "vocab", status: "approved", source: "ai", ...o }) as Item;
    const { deliverable, remaining } = countStock(
      [
        item("a1", {}),
        item("a2", {}),
        item("p1", { source: "past" }),
        item("p2", { source: "past" }),
        item("p3", { source: "past", status: "disabled" }),
        item("d1", { type: "conversation", genre: "dialogue", source: "past" }),
      ],
      new Set(["a1", "p1"]),
    );
    expect(deliverable.vocab).toBe(2);
    expect(remaining.ai.vocab).toBe(1);
    expect(remaining.past).toMatchObject({ vocab: 1, dialogue: 1, conversation: 0 });
  });
});
