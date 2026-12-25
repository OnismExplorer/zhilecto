import type { QuestionType } from "@/lib/question-types";
import { z } from "zod";

/** Question types AI can draft (and 举一反三 can start from). */
export const DRAFT_TYPES = ["essay", "single", "multiple", "judge", "blank"] as const;
export const SIMILAR_TYPES: readonly QuestionType[] = DRAFT_TYPES;

/** Model output shapes (validated on receipt and again when the user confirms a draft). */
export const draftQuestion = z.object({
  prompt: z.string().min(1).max(2000),
  key_points_md: z.string().max(4000),
  answer_md: z.string().min(1).max(20000),
  topic: z.string().max(50),
  tags: z.array(z.string().max(30)).max(10),
  difficulty: z.enum(["easy", "medium", "hard"]),
  /** Objective drafts (optional; essay when missing). */
  type: z.enum(DRAFT_TYPES).optional(),
  options: z.array(z.string().max(500)).max(6).optional(),
  /** Indexes of the correct options. */
  correct: z.array(z.number().int().min(0).max(5)).max(6).optional(),
  judge: z.boolean().nullable().optional(),
  /** Accepted answers per blank. */
  blanks: z.array(z.array(z.string().max(200)).max(5)).max(10).optional(),
});
export const splitOutput = z.object({ questions: z.array(draftQuestion).max(30) });

/** 拍照录题: `figure` is the number of the picture a question needs to be understood. */
export const scanOutput = z.object({ questions: z.array(draftQuestion.extend({ figure: z.number().int().min(1).max(20).nullable().optional() })).max(30) });

export const classifyOutput = z.object({
  items: z.array(z.object({ id: z.string(), topic: z.string().max(50), tags: z.array(z.string().max(30)).max(10) })).max(50),
});

export const followupOutput = z.object({
  followups: z.array(z.object({ prompt: z.string().min(1).max(2000), answer_md: z.string().min(1).max(20000) })).max(8),
});

export type DraftQuestion = z.output<typeof draftQuestion>;
export type SplitPayload = z.output<typeof splitOutput>;
export type ClassifyPayload = z.output<typeof classifyOutput> & { questions?: Record<string, string> };
export type FollowupPayload = z.output<typeof followupOutput> & { sourcePrompt?: string; topic?: string };

/** Drafted test cases of a coding question; `expected` only when outputs were requested. */
export const codingCasesOutput = z.object({
  cases: z.array(z.object({ stdin: z.string().max(65536), expected: z.string().max(65536).optional(), note: z.string().max(200).optional() })).max(60),
});

/** AI assessment of an open answer: a suggestion only, the user still rates themselves. */
export const gradeOutput = z.object({
  score: z.number().int().min(0).max(100),
  summary: z.string().max(400),
  strengths: z.array(z.string().max(200)).max(5),
  missing: z.array(z.string().max(200)).max(6),
  suggestion: z.enum(["again", "hard", "good"]),
});
export type PointStatus = "covered" | "partial" | "missed";
export type AiFeedback = z.output<typeof gradeOutput> & {
  model: string;
  at: string;
  /** 系统设计题: each key point with how well the design covers it (the score is their average)… */
  points?: { text: string; status: PointStatus; comment: string }[];
  /** …and what an interviewer would ask next. */
  followups?: string[];
};

/** 系统设计题: the design judged one key point at a time, by the point's number. */
export const designGradeOutput = z.object({
  points: z.array(z.object({ n: z.number().int(), status: z.enum(["covered", "partial", "missed"]), comment: z.string().max(300) })).max(30),
  summary: z.string().max(400),
  strengths: z.array(z.string().max(200)).max(5),
  risks: z.array(z.string().max(200)).max(5),
  followups: z.array(z.string().max(300)).max(3),
});

/** Why an answer went wrong (practice): advice for the learner, never a grade. */
export const reviewOutput = z.object({
  diagnosis: z.string().min(1).max(600),
  misconception: z.string().max(400),
  explanation_md: z.string().min(1).max(4000),
  tips: z.array(z.string().max(200)).max(4),
});
export type AiReview = z.output<typeof reviewOutput> & { model: string; at: string };

/** A job description read as skill areas (mapped onto topics) plus interview questions for the gaps. */
export const jdPlanOutput = z.object({
  name: z.string().min(1).max(60),
  role: z.string().max(60),
  summary: z.string().max(600),
  areas: z
    .array(
      z.object({
        name: z.string().min(1).max(50),
        topic: z.string().min(1).max(50),
        importance: z.enum(["core", "important", "bonus"]),
        reason: z.string().max(200),
      }),
    )
    .min(1)
    .max(12),
  questions: z.array(draftQuestion).max(8),
});
export type JdPlanOutput = z.output<typeof jdPlanOutput>;

/** 分级提示 for a coding question: a nudge, never the solution's code. */
export const codingHintOutput = z.object({ hint_md: z.string().min(1).max(2000) });
export type CodingHint = { level: number; hintMd: string };

/** 代码点评 of an accepted coding answer. */
export const codeReviewOutput = z.object({
  summary: z.string().min(1).max(400),
  time_complexity: z.string().max(80),
  space_complexity: z.string().max(80),
  edge_cases: z.array(z.string().max(200)).max(5),
  readability: z.array(z.string().max(200)).max(5),
  better_md: z.string().max(4000),
});
export type CodeReview = z.output<typeof codeReviewOutput> & { model: string; at: string };
