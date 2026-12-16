import { z } from "zod";
import { QUESTION_TYPES } from "@/lib/question-types";

export const EXAM_COUNTS = [10, 20, 30, 50] as const;
export const EXAM_DURATIONS = [10, 20, 30, 45, 60, 90, 120] as const;
export const MAX_EXAM_QUESTIONS = 100;

/**
 * What an exam draws from. Within one dimension the choices are alternatives (any of these
 * topics); across dimensions they narrow down (these topics AND this knowledge item).
 */
export const examConfigSchema = z.object({
  title: z.string().trim().max(100, "标题最多 100 字").default(""),
  topics: z.array(z.union([z.uuid(), z.literal("none")])).max(50).default([]),
  knowledge: z.array(z.uuid()).max(50).default([]),
  tags: z.array(z.uuid()).max(50).default([]),
  types: z.array(z.enum(QUESTION_TYPES)).min(1, "至少选择一种题型").default([...QUESTION_TYPES]),
  difficulty: z.array(z.enum(["easy", "medium", "hard"])).default([]),
  /** Draw only from the wrong-answer book or starred questions. */
  source: z.enum(["all", "wrong", "starred"]).default("all"),
  count: z.number().int().min(1, "至少 1 道").max(MAX_EXAM_QUESTIONS, `最多 ${MAX_EXAM_QUESTIONS} 道`).default(20),
  /** null: no time limit. */
  durationMinutes: z.number().int().min(1).max(360).nullable().default(30),
  /** Points per question of each type (default 1); the score is reported out of 100. */
  points: z.partialRecord(z.enum(QUESTION_TYPES), z.number().int().min(1).max(20)).default({}),
});
export type ExamConfig = z.output<typeof examConfigSchema>;

/** Points of one question in an exam. */
export const pointsOf = (c: Pick<ExamConfig, "points"> | null | undefined, type: (typeof QUESTION_TYPES)[number]) => c?.points?.[type] ?? 1;

/** Weighted score (0–1) and points of graded items; open items without a rating are left out. */
export function weightedScore(config: Pick<ExamConfig, "points"> | null | undefined, items: { type: (typeof QUESTION_TYPES)[number]; score: number | null }[]) {
  let got = 0;
  let max = 0;
  let pending = 0;
  for (const i of items) {
    const p = pointsOf(config, i.type);
    if (i.score === null) {
      pending += p;
      continue;
    }
    got += i.score * p;
    max += p;
  }
  return { got, max, pending, ratio: max ? got / max : null };
}
