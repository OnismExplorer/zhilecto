import { z } from "zod";
import { LIMITS } from "./limits";
import { casesBytes, CODING_LIMITS, codingCasesSchema, type CodingCase } from "@/lib/coding-task";
import type { CodingKey } from "@/lib/question-types";
import { keyPoints } from "@/lib/recall";
import { defaultExplanation, functionCaseProblem, QUESTION_TYPES, validateTypeData } from "@/lib/question-types";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "简单", medium: "中等", hard: "困难" };

/** Normalizes line endings so equality checks and length limits are consistent. */
export const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

const md = (label: string) =>
  z
    .string()
    .transform(normalizeNewlines)
    .pipe(z.string().max(LIMITS.markdownMax, `${label}不能超过 ${LIMITS.markdownMax.toLocaleString()} 字符`));

export function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

const optionalUrl = z
  .string()
  .trim()
  .max(LIMITS.sourceUrlMax, "链接过长")
  .refine((v) => v === "" || isSafeHttpUrl(v), "请输入 http:// 或 https:// 开头的链接")
  .transform((v) => (v === "" ? null : v));

const optionalNote = z
  .string()
  .trim()
  .max(LIMITS.sourceNoteMax, `来源备注不能超过 ${LIMITS.sourceNoteMax} 字符`)
  .transform((v) => (v === "" ? null : v));

export const topicName = z
  .string()
  .trim()
  .max(LIMITS.topicNameMax, `专题名称不能超过 ${LIMITS.topicNameMax} 字符`);

export const tagName = z
  .string()
  .trim()
  .min(1, "标签不能为空")
  .max(LIMITS.tagNameMax, `单个标签不能超过 ${LIMITS.tagNameMax} 字符`);

/** Tags: trimmed, de-duplicated case-insensitively, at most 10. */
export const tagList = z
  .array(tagName)
  .transform((tags) => {
    const seen = new Set<string>();
    return tags.filter((t) => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  })
  .pipe(z.array(z.string()).max(LIMITS.tagsPerItem, `标签最多 ${LIMITS.tagsPerItem} 个`));

const idList = z.array(z.uuid()).max(LIMITS.linksPerItem, `最多关联 ${LIMITS.linksPerItem} 条`);

const questionFields = z.object({
  title: z.string().trim().max(LIMITS.titleMax).optional(),
  judgeCases: codingCasesSchema.optional(),
  type: z.enum(QUESTION_TYPES, "题型无效").default("essay"),
  prompt: z
    .string()
    .transform(normalizeNewlines)
    .pipe(
      z
        .string()
        .refine((v) => v.trim().length > 0, "题干不能为空")
        .refine((v) => v.length <= LIMITS.promptMax, `题干不能超过 ${LIMITS.promptMax.toLocaleString()} 字符`),
    ),
  /** Choice options (single / multiple). */
  options: z.unknown().optional(),
  /** Type-specific answer (validated by validateTypeData). */
  answerKey: z.unknown().optional(),
  keyPointsMd: md("核心要点").default(""),
  /** Reference answer (essay), explanation (objective types) or reference solution (coding). */
  answerMd: md("参考答案").default(""),
  personalAnswerMd: md("我的回答").default(""),
  pitfallsMd: md("易错提醒").default(""),
  topic: topicName.default(""),
  tags: tagList.default([]),
  difficulty: z.enum(DIFFICULTIES, "难度只能是 easy / medium / hard").default("medium"),
  sourceUrl: optionalUrl.prefault(""),
  sourceNote: optionalNote.prefault(""),
  externalId: z
    .string()
    .trim()
    .max(LIMITS.externalIdMax, `外部标识不能超过 ${LIMITS.externalIdMax} 字符`)
    .transform((v) => (v === "" ? null : v))
    // prefault (not default): an omitted value still goes through the transform above.
    .prefault(""),
  knowledgeIds: idList.default([]),
});

/** 系统设计题 are assessed point by point. */
export const NO_POINTS = "系统设计题至少写一条核心要点，作答后按要点逐条对照";

/**
 * A question of any type. Objective types are checked against their options and answer key;
 * an empty explanation is filled from the key so every question has readable answer text.
 */
export const questionInput = questionFields
  .superRefine((q, ctx) => {
    const r = validateTypeData(q.type, q.options, q.answerKey);
    if (!r.ok) for (const [path, message] of Object.entries(r.errors)) ctx.addIssue({ code: "custom", path: [path], message });
    if (q.type === "essay" && !q.answerMd.trim()) {
      ctx.addIssue({ code: "custom", path: ["answerMd"], message: "参考答案不能为空" });
    }
    if (q.type === "design" && !keyPoints(q.keyPointsMd).length) {
      ctx.addIssue({ code: "custom", path: ["keyPointsMd"], message: NO_POINTS });
    }
    if (q.type === "coding" && r.ok) {
      const cases: CodingCase[] = [...((r.answerKey as CodingKey).samples ?? []), ...(q.judgeCases ?? [])];
      if (cases.length > CODING_LIMITS.cases) ctx.addIssue({ code: "custom", path: ["judgeCases"], message: `样例与隐藏用例合计最多 ${CODING_LIMITS.cases} 个` });
      if (casesBytes(cases) > CODING_LIMITS.totalBytes) ctx.addIssue({ code: "custom", path: ["judgeCases"], message: `测试数据总大小不能超过 ${CODING_LIMITS.totalBytes / 1_000_000} MB` });
      if ((r.answerKey as CodingKey).style === "function") {
        const problem = functionCaseProblem(r.answerKey as CodingKey, q.judgeCases ?? []);
        if (problem) ctx.addIssue({ code: "custom", path: ["judgeCases"], message: `隐藏用例 ${problem}` });
      }
    }
  })
  .transform((q) => {
    const r = validateTypeData(q.type, q.options, q.answerKey);
    const typed = r.ok ? r : { options: null, answerKey: null };
    const answerMd = q.answerMd.trim() ? q.answerMd : defaultExplanation(q.type, typed.options, typed.answerKey);
    return { ...q, options: typed.options, answerKey: typed.answerKey, answerMd };
  });
export type QuestionInput = z.input<typeof questionInput>;
export type QuestionData = z.output<typeof questionInput>;

export const knowledgeInput = z.object({
  title: z
    .string()
    .trim()
    .min(1, "标题不能为空")
    .max(LIMITS.titleMax, `标题不能超过 ${LIMITS.titleMax} 字符`),
  summary: z
    .string()
    .trim()
    .max(LIMITS.summaryMax, `一句话总结不能超过 ${LIMITS.summaryMax} 字符`)
    .default(""),
  bodyMd: md("正文").refine((v) => v.trim().length > 0, "正文不能为空"),
  topic: topicName.default(""),
  tags: tagList.default([]),
  sourceUrl: optionalUrl.prefault(""),
  sourceNote: optionalNote.prefault(""),
  questionIds: idList.default([]),
});
export type KnowledgeInput = z.input<typeof knowledgeInput>;
export type KnowledgeData = z.output<typeof knowledgeInput>;

export const settingsInput = z.object({
  timezone: z.string().trim().min(1).max(64),
  dailyNewLimit: z.coerce.number().int("请输入整数").min(0, "最少为 0").max(20, "最多为 20"),
  dailyGoal: z.coerce.number().int("请输入整数").min(1, "最少为 1").max(200, "最多为 200").optional(),
});

export const ratingInput = z.object({
  sessionId: z.uuid(),
  itemId: z.uuid(),
  rating: z.enum(["again", "hard", "good"]),
  requestId: z.uuid(),
  expectedStateVersion: z.number().int().min(0),
});
