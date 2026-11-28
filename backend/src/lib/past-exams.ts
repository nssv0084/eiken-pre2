import { z } from "zod";
import type { ExamGrade, Item, PassageGenre, QuestionType } from "../../../shared/types";

const ReadingQuestion = z.object({
  question_no: z.number().int().positive(),
  section: z.string().min(1),
  section_type: z.string().min(1),
  passage_id: z.string().nullable(),
  passage_title: z.string().nullable(),
  passage_text: z.string().nullable(),
  question_text: z.string().min(1),
  choices: z.array(z.string()),
  answer: z.number().int(),
});

// 回ごとのJSON。ライティングとリスニングは取り込まないので中身を見ない（GEN-14）
export const PastExamFile = z.object({
  exam_id: z.string().regex(/^\d{4}-\d$/),
  grade: z.enum(["pre-2", "pre-2-plus"]),
  exam_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reading: z.array(ReadingQuestion).min(1),
});
export type PastExamFile = z.infer<typeof PastExamFile>;
type ReadingQuestion = z.infer<typeof ReadingQuestion>;

const SECTION_TYPES: Record<string, { type: QuestionType; genre?: PassageGenre }> = {
  vocabulary: { type: "vocab" },
  conversation: { type: "conversation" },
  cloze_passage: { type: "cloze" },
  email_reading: { type: "reading", genre: "email" },
  long_reading: { type: "reading", genre: "explanation" },
};

const blankOf = (no: number) => new RegExp(`\\(\\s*${no}\\s*\\)`);

// 本番の問題番号の空所 ( 21 ) を、アプリの形式 ( 1 ) に振り直す
function renumberBlanks(text: string, numbers: number[]): string | null {
  let out = text;
  for (const [i, no] of numbers.entries()) {
    if (!blankOf(no).test(out)) return null;
    out = out.replace(blankOf(no), `( ${i + 1} )`);
  }
  return out;
}

function checkChoices(q: ReadingQuestion): string | null {
  if (q.choices.length !== 4) return `問題${q.question_no}の選択肢が4つではありません`;
  if (q.choices.some((c) => c.trim() === "")) return `問題${q.question_no}に空の選択肢があります`;
  if (new Set(q.choices.map((c) => c.trim().toLowerCase())).size !== 4) return `問題${q.question_no}の選択肢が重複しています`;
  if (q.answer < 1 || q.answer > 4) return `問題${q.question_no}の正解番号が1〜4ではありません`;
  return null;
}

export const pastItemId = (examGrade: ExamGrade, examId: string, firstNo: number) => `past-${examGrade}-${examId}-${firstNo}`;

// 過去問の1回分を、出題単位（Item）に変える。形式の崩れた問題は取り込まず、理由を errors に入れる
export function convertPastExam(file: PastExamFile, now: string): { items: Item[]; errors: string[] } {
  const examGrade: ExamGrade = file.grade === "pre-2-plus" ? "pre2plus" : "pre2";
  const groups = new Map<string, ReadingQuestion[]>();
  for (const q of [...file.reading].sort((a, b) => a.question_no - b.question_no)) {
    const key = q.passage_id ?? `q${q.question_no}`;
    groups.set(key, [...(groups.get(key) ?? []), q]);
  }

  const items: Item[] = [];
  const errors: string[] = [];
  for (const qs of groups.values()) {
    const first = qs[0];
    const kind = SECTION_TYPES[first.section_type];
    if (!kind) {
      errors.push(`問題${first.question_no}: 知らない大問の種類です（${first.section_type}）`);
      continue;
    }
    const choiceError = qs.map(checkChoices).find((e) => e);
    if (choiceError) {
      errors.push(choiceError);
      continue;
    }
    const numbers = qs.map((q) => q.question_no);
    const id = pastItemId(examGrade, file.exam_id, first.question_no);
    const dialogue = kind.type === "conversation" && qs.length > 1;
    const hasPassage = kind.type === "cloze" || kind.type === "reading" || dialogue;

    let passage: string | undefined;
    let stems: string[];
    if (kind.type === "vocab") {
      stems = [first.question_text.replace(/\(\s+\)/, "( )")];
    } else if (kind.type === "conversation" && !dialogue) {
      // 短い会話は、会話そのものを問題文にする（AI問題と同じ形）
      const stem = first.passage_text?.replace(blankOf(first.question_no), "( )");
      if (!stem || stem === first.passage_text) {
        errors.push(`問題${first.question_no}: 会話に空所 ( ${first.question_no} ) がありません`);
        continue;
      }
      stems = [stem];
    } else if (kind.type === "reading") {
      passage = first.passage_text ?? undefined;
      stems = qs.map((q) => q.question_text);
    } else {
      const renumbered = first.passage_text ? renumberBlanks(first.passage_text, numbers) : null;
      if (!renumbered) {
        errors.push(`問題${numbers.join("・")}: 本文に空所 ( ${numbers.join(" ), ( ")} ) がそろっていません`);
        continue;
      }
      passage = renumbered;
      stems = numbers.map((_, i) => `( ${i + 1} )`);
    }
    if (hasPassage && !passage?.trim()) {
      errors.push(`問題${first.question_no}: 本文がありません`);
      continue;
    }

    items.push({
      id,
      grade: "pre2",
      type: kind.type,
      status: "approved",
      genre: dialogue ? "dialogue" : kind.genre,
      title: first.passage_title ?? undefined,
      passage,
      questions: qs.map((q, i) => ({
        id: `${id}:${i}`,
        stem: stems[i],
        choices: q.choices,
        answerIndex: q.answer - 1,
        explanation: "",
      })),
      source: "past",
      past: { examGrade, examId: file.exam_id, examDate: file.exam_date, section: first.section, numbers },
      createdAt: now,
      updatedAt: now,
    });
  }
  return { items, errors };
}

// 取り込み直すときは、講師が付けた解説・報告・無効化を消さない
export function mergeReimport(existing: Item | undefined, fresh: Item): Item {
  if (!existing) return fresh;
  return {
    ...fresh,
    status: existing.status === "disabled" || existing.status === "reported" ? existing.status : fresh.status,
    reports: existing.reports,
    questions: fresh.questions.map((q, i) => ({ ...q, explanation: q.explanation || (existing.questions[i]?.explanation ?? "") })),
    createdAt: existing.createdAt,
  };
}
