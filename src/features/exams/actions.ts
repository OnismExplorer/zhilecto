"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { assertWritable } from "@/lib/maintenance";
import { withUser } from "@/lib/db";
import { responseSchema } from "@/lib/question-types";
import { RATINGS } from "@/lib/review/scheduler";
import { gradeOpenAnswer } from "@/features/ai/grade";
import { examConfigSchema } from "./schemas";
import { getJudge } from "@/lib/judge";
import { judgeQuestionCode, serverJudgeLanguages } from "@/features/questions/coding-judge";
import { judgeRoute } from "@/lib/coding-languages";
import { VERDICTS } from "@/lib/coding-task";
import type { CodingKey } from "@/lib/question-types";
import { browserGrades, codingAnswers, createExam, deleteExam, examItemForAi, examPool, rateExamItem, saveExamAiFeedback, saveExamAnswer, submitExam } from "./service";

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

/** Where an exam's coding answer in `language` is judged now: the judge service, the browser, or neither. */
function examRoute(language: string, key: CodingKey) {
  const languages = serverJudgeLanguages();
  return judgeRoute(languages.length ? "server" : "browser", language, languages, key.style);
}

const browserJudged = z
  .array(
    z.object({
      itemId: id,
      verdict: z.enum(VERDICTS),
      passed: z.number().int().min(0),
      total: z.number().int().min(1).max(200),
      sample: z.object({ index: z.number().int().min(0), verdict: z.enum(VERDICTS), actual: z.string().max(70000).optional(), message: z.string().max(2000).optional() }).optional(),
    }),
  )
  .max(200);

/**
 * Every test case of the coding answers this exam judges in the browser (their language runs there
 * and not on the judge service), fetched when the exam is submitted — never while answering.
 */
export async function examBrowserCasesAction(examId: string) {
  return authed(
    async (user) => {
      const rows = await withUser(user.id, (tx) => codingAnswers(tx, id.parse(examId)));
      return rows.flatMap((a) =>
        a.response?.kind === "code" && a.answerKey && a.response.code.trim() && examRoute(a.response.language ?? a.answerKey.language, a.answerKey) === "browser"
          ? [{ itemId: a.id, cases: [...(a.answerKey.samples ?? []), ...(a.judgeCases ?? [])] }]
          : [],
      );
    },
    { readOnly: true },
  );
}

/**
 * Submits an exam. Coding answers are judged on every test case: by the judge service when it
 * runs their language, otherwise with the results the browser sent (`judged`, see
 * examBrowserCasesAction); anything else waits for a self-rating.
 */
export async function submitExamAction(examId: string, timeUp = false, judgedInBrowser: unknown = []) {
  return authed(async (user) => {
    const examKey = id.parse(examId);
    const answers = await withUser(user.id, (tx) => codingAnswers(tx, examKey));
    const judged = browserGrades(answers, browserJudged.parse(judgedInBrowser), examRoute);
    if (getJudge().available) {
      for (const a of answers) {
        if (a.response?.kind !== "code" || judged.has(a.id)) continue;
        const g = await judgeQuestionCode(user.id, a.questionId, a.response.code, a.response.language);
        if (g) judged.set(a.id, g);
      }
    }
    const res = await withUser(user.id, (tx) => submitExam(tx, user.id, examKey, z.boolean().parse(timeUp), judged));
    revalidatePath("/exams");
    revalidatePath("/wrong");
    return res;
  });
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
