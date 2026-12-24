"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { assertWritable, writesClosed } from "@/lib/maintenance";
import { withUser } from "@/lib/db";
import { responseSchema } from "@/lib/question-types";
import { RATINGS } from "@/lib/review/scheduler";
import { gradeOpenAnswer } from "@/features/ai/grade";
import { examConfigSchema } from "./schemas";
import { CODING_LIMITS, VERDICTS } from "@/lib/coding-task";
import { examRoute, forJudge, judgeExam } from "./judging";
import { beginJudging, browserGrades, codingAnswerCases, codingAnswers, createExam, deleteExam, examItemForAi, examPool, rateExamItem, saveExamAiFeedback, saveExamAnswer, submitExam, watchJudging } from "./service";

const id = z.uuid();

export async function examPoolAction(config: unknown) {
  return authed(async (user) => withUser(user.id, (tx) => examPool(tx, examConfigSchema.parse(config))), { readOnly: true });
}

export async function createExamAction(config: unknown) {
  return authed(async (user) => {
    const c = examConfigSchema.parse(config);
    const res = await withUser(user.id, (tx) => createExam(tx, user.id, c));
    revalidatePath("/exams");
    return res;
  });
}

/** Autosave while answering. Other pages need no refresh for this, so no change event is sent. */
export async function saveExamAnswerAction(input: unknown) {
  return authed(
    async (user) => {
      await assertWritable(user.id);
      const data = z.object({ examId: id, itemId: id, response: responseSchema.nullable().optional(), flagged: z.boolean().optional() }).parse(input);
      return withUser(user.id, (tx) => saveExamAnswer(tx, user.id, data));
    },
    { readOnly: true },
  );
}

const browserJudged = z
  .array(
    z.object({
      itemId: id,
      verdict: z.enum(VERDICTS),
      passed: z.number().int().min(0),
      total: z.number().int().min(1).max(CODING_LIMITS.cases),
      sample: z.object({ index: z.number().int().min(0), verdict: z.enum(VERDICTS), actual: z.string().max(70000).optional(), message: z.string().max(2000).optional() }).optional(),
    }),
  )
  .max(200);

/**
 * The coding answers this exam judges in the browser (their language runs there and not on the
 * judge service), asked for when the exam is submitted, never while answering. Their test cases
 * come one answer at a time (examBrowserCasesAction).
 */
export async function examBrowserAnswersAction(examId: string) {
  return authed(
    async (user) => {
      const rows = await withUser(user.id, (tx) => codingAnswers(tx, id.parse(examId)));
      return rows.flatMap((a) => (a.caseTotal && a.response?.kind === "code" && a.answerKey && a.response.code.trim() && examRoute(a.response.language ?? a.answerKey.language, a.answerKey) === "browser" ? [a.id] : []));
    },
    { readOnly: true },
  );
}

/** Every test case of one of those answers. */
export async function examBrowserCasesAction(examId: string, itemId: string) {
  return authed((user) => withUser(user.id, (tx) => codingAnswerCases(tx, id.parse(examId), id.parse(itemId))), { readOnly: true });
}

/**
 * Submits an exam: it is closed and graded at once, with the results of coding answers the browser
 * judged (`judged`, see examBrowserCasesAction). Those the judge service runs are judged after the
 * response, on every test case (see judgeExam); anything else waits for a self-rating.
 */
export async function submitExamAction(examId: string, timeUp = false, judgedInBrowser: unknown = []) {
  return authed(async (user) => {
    const examKey = id.parse(examId);
    const auto = z.boolean().parse(timeUp);
    const results = browserJudged.parse(judgedInBrowser);
    const res = await withUser(user.id, async (tx) => {
      const judged = browserGrades(await codingAnswers(tx, examKey), results, examRoute);
      const submitted = await submitExam(tx, user.id, examKey, auto, judged);
      const waiting = forJudge(await codingAnswers(tx, examKey)).length;
      return { ...submitted, judging: waiting > 0 && (await beginJudging(tx, examKey, waiting)) };
    });
    if (res.judging) after(() => judgeExam(user.id, examKey));
    revalidatePath("/exams");
    revalidatePath("/wrong");
    return res;
  });
}

/** Judges the coding answers of a submitted exam that still have no grade (the judge was interrupted or unavailable). */
export async function judgeExamAction(examId: string) {
  return authed(async (user) => {
    const examKey = id.parse(examId);
    const begun = await withUser(user.id, async (tx) => {
      const waiting = forJudge(await codingAnswers(tx, examKey)).length;
      if (!waiting) throw new ActionFailure("VALIDATION", "没有可以自动评测的编程题。");
      return beginJudging(tx, examKey, waiting);
    });
    if (begun) after(() => judgeExam(user.id, examKey));
  });
}

/** How far the judge is with a submitted exam (null: it is done). */
export async function examJudgingAction(examId: string) {
  return authed(
    async (user) => {
      const write = !(await writesClosed(user.id));
      return withUser(user.id, (tx) => watchJudging(tx, id.parse(examId), { write }));
    },
    { readOnly: true },
  );
}

export async function rateExamItemAction(input: unknown) {
  return authed(async (user) => {
    const data = z.object({ examId: id, itemId: id, rating: z.enum(RATINGS) }).parse(input);
    return withUser(user.id, (tx) => rateExamItem(tx, user.id, data));
  });
}

export async function aiGradeExamItemAction(input: unknown) {
  return authed(async (user) => {
    const { examId, itemId } = z.object({ examId: id, itemId: id }).parse(input);
    const item = await withUser(user.id, (tx) => examItemForAi(tx, examId, itemId));
    if (!item) throw new ActionFailure("NOT_FOUND", "考试题目不存在。");
    if (item.status !== "submitted") throw new ActionFailure("CONFLICT", "交卷后才能使用 AI 评测。");
    const r = item.response;
    const answer = r?.kind === "text" ? r.text : r?.kind === "code" ? "```\n" + r.code + "\n```" : "";
    if (!answer.trim()) throw new ActionFailure("VALIDATION", "这道题没有作答。");
    const feedback = await gradeOpenAnswer(user.id, item.questionId, answer.slice(0, 20000));
    await withUser(user.id, (tx) => saveExamAiFeedback(tx, itemId, feedback));
    return feedback;
  });
}

export async function deleteExamAction(examId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deleteExam(tx, id.parse(examId)));
    revalidatePath("/exams");
  });
}
