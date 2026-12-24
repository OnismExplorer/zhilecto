"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { ratingInput } from "@/lib/validation/schemas";
import { parseQuestionFilters } from "@/features/questions/filters";
import {
  buildCustomQueue,
  buildPracticeQueue,
  practicePoolSize,
  savePracticePreset,
  deletePracticePreset,
  buildDailyQueue,
  createSession,
  CUSTOM_SESSION_SIZES,
  DURATION_PRESETS,
  endOpenSession,
  finishSession,
  pauseSession,
  rateItem,
  skipItem,
  answerItem,
  undoRating,
  saveItemAiFeedback,
} from "./service";
import { QUESTION_TYPES, responseSchema } from "@/lib/question-types";
import { gradeOpenAnswer } from "@/features/ai/grade";
import { getJudge } from "@/lib/judge";
import { judgePractice, judgeQuestionCode, questionPracticeCases, runCustomOnJudge, runOnJudge, serverJudgeLanguages, type PracticeRun } from "@/features/questions/coding-judge";
import { CODING_LANGUAGES, type CodingKey } from "@/lib/question-types";
import { CODING_LIMITS, VERDICTS } from "@/lib/coding-task";
import { judgeRoute } from "@/lib/coding-languages";
import { nextCodingQuestions, submitCode } from "./coding";
import { practiceConfig, presetName } from "./practice-config";
import { LIMITS } from "@/lib/validation/limits";

const id = z.uuid();
const elapsed = z.number().int().min(0).max(24 * 3600_000).optional();

const typeList = z.array(z.enum(QUESTION_TYPES)).min(1, "至少选择一种题型").max(QUESTION_TYPES.length).optional();

export async function startDailySessionAction(minutes: number, replaceOpen = false, types?: unknown) {
  return authed(async (user) => {
    const preset = DURATION_PRESETS.find((p) => p.minutes === minutes);
    if (!preset) throw new ActionFailure("VALIDATION", "请选择 3、5 或 15 分钟。");
    const chosen = typeList.parse(types);
    const res = await withUser(user.id, async (tx) => {
      if (replaceOpen) await endOpenSession(tx);
      const ids = await buildDailyQueue(tx, user.id, preset.count, chosen);
      return createSession(tx, user.id, "daily", ids, { minutes, ...(chosen ? { types: chosen } : {}) });
    });
    revalidatePath("/today");
    return res;
  });
}

/** Free practice: chosen types, topic, tag, difficulty …, 1–50 questions, weakest first or random. */
export async function startPracticeSessionAction(input: unknown, replaceOpen = false) {
  return authed(async (user) => {
    const { count, order, recite, ...filters } = practiceConfig.parse(input);
    const res = await withUser(user.id, async (tx) => {
      if (replaceOpen) await endOpenSession(tx);
      const ids = await buildPracticeQueue(tx, { ...filters, size: count, order });
      if (!ids.length) throw new ActionFailure("NOT_FOUND", "没有符合条件的题目，换个题型或范围试试。");
      const session = await createSession(tx, user.id, "custom", ids, { mode: "practice", ...filters, count, order, ...(recite ? { recite } : {}) });
      return { ...session, requested: count };
    });
    revalidatePath("/today");
    return res;
  });
}

/** How many questions free practice can draw from (shown while choosing filters). */
export async function practicePoolAction(input: unknown) {
  return authed(
    async (user) => {
      const filters = practiceConfig.omit({ count: true, order: true, recite: true }).parse(input);
      return withUser(user.id, (tx) => practicePoolSize(tx, filters));
    },
    { readOnly: true },
  );
}

export async function savePracticePresetAction(name: unknown, config: unknown) {
  return authed(async (user) => withUser(user.id, (tx) => savePracticePreset(tx, user.id, presetName.parse(name), practiceConfig.parse(config))));
}

export async function deletePracticePresetAction(presetId: string) {
  return authed(async (user) => withUser(user.id, (tx) => deletePracticePreset(tx, user.id, id.parse(presetId))));
}

export async function startCustomSessionAction(params: Record<string, string>, size: number, replaceOpen = false) {
  return authed(async (user) => {
    if (!CUSTOM_SESSION_SIZES.includes(size as (typeof CUSTOM_SESSION_SIZES)[number])) {
      throw new ActionFailure("VALIDATION", "题量无效。");
    }
    const { page: _p, sort: _s, ...filters } = parseQuestionFilters(params);
    const res = await withUser(user.id, async (tx) => {
      if (replaceOpen) await endOpenSession(tx);
      const ids = await buildCustomQueue(tx, filters, size);
      return createSession(tx, user.id, "custom", ids, filters);
    });
    revalidatePath("/today");
    return res;
  });
}

/** Practice exactly these questions (a single question, or the ones missed in a session / exam). */
export async function startQuestionsSessionAction(questionIds: unknown, replaceOpen = false, recite = false) {
  return authed(async (user) => {
    const ids = z.array(z.uuid()).min(1, "没有可练习的题目").max(100).parse(questionIds);
    const reciting = z.boolean().parse(recite);
    const res = await withUser(user.id, async (tx) => {
      if (replaceOpen) await endOpenSession(tx);
      const rows = await tx<{ id: string }[]>`
        SELECT id FROM questions WHERE ${tx.owner()} AND archived_at IS NULL AND id IN ${tx.in(ids)}`;
      const keep = new Set(rows.map((r) => r.id));
      return createSession(tx, user.id, "custom", ids.filter((i) => keep.has(i)), { questions: ids.length, ...(reciting ? { recite: true } : {}) });
    });
    revalidatePath("/today");
    return res;
  });
}

export async function rateItemAction(input: unknown) {
  return authed(async (user) => {
    const data = ratingInput.extend({ elapsedMs: elapsed }).parse(input);
    const res = await withUser(user.id, (tx) => rateItem(tx, user.id, data));
    revalidatePath("/today");
    return res;
  });
}

export async function skipItemAction(sessionId: string, itemId: string, elapsedMs?: number) {
  return authed(async (user) =>
    withUser(user.id, (tx) => skipItem(tx, id.parse(sessionId), id.parse(itemId), elapsed.parse(elapsedMs))),
  );
}

export async function pauseSessionAction(sessionId: string, elapsedMs?: number) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => pauseSession(tx, id.parse(sessionId), elapsed.parse(elapsedMs)));
    revalidatePath("/today");
  });
}

export async function finishSessionAction(sessionId: string, elapsedMs?: number) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => finishSession(tx, id.parse(sessionId), elapsed.parse(elapsedMs)));
    revalidatePath("/today");
  });
}

export async function endOpenSessionAction() {
  return authed(async (user) => {
    await withUser(user.id, (tx) => endOpenSession(tx));
    revalidatePath("/today");
  });
}

export async function answerItemAction(input: unknown) {
  return authed(async (user) => {
    const data = z
      .object({
        sessionId: id,
        itemId: id,
        response: responseSchema,
        elapsedMs: elapsed,
        // Objective answers are rated by their grade in the same transaction.
        rate: z.object({ requestId: id, expectedStateVersion: z.number().int().min(0) }).optional(),
      })
      .parse(input);
    let judged = null;
    if (data.response.kind === "code" && getJudge().available) {
      // The judge runs outside the transaction (it may take seconds).
      const [item] = await withUser(user.id, (tx) => tx<{ questionId: string }[]>`
        SELECT question_id FROM practice_session_items WHERE ${tx.owner()} AND id = ${data.itemId} AND session_id = ${data.sessionId}`);
      if (item) judged = await judgeQuestionCode(user.id, item.questionId, data.response.code, data.response.language);
    }
    const res = await withUser(user.id, (tx) => answerItem(tx, user.id, { ...data, judged }));
    if (res.rated) revalidatePath("/today");
    return res;
  });
}

/** AI score (0–100) of an open answer, saved with the session item. A suggestion only. */
export async function aiGradeItemAction(input: unknown) {
  return authed(async (user) => {
    const { sessionId, itemId, answer } = z.object({ sessionId: id, itemId: id, answer: z.string().trim().min(1, "请先写下你的回答").max(LIMITS.answerMax) }).parse(input);
    const [item] = await withUser(user.id, (tx) => tx<{ questionId: string }[]>`
      SELECT question_id FROM practice_session_items WHERE ${tx.owner()} AND id = ${itemId} AND session_id = ${sessionId}`);
    if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
    const feedback = await gradeOpenAnswer(user.id, item.questionId, answer);
    await withUser(user.id, (tx) => saveItemAiFeedback(tx, itemId, feedback));
    return feedback;
  });
}

export async function undoRatingAction(sessionId: string, itemId: string) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => undoRating(tx, user.id, { sessionId: id.parse(sessionId), itemId: id.parse(itemId) }));
    revalidatePath("/today");
    return res;
  });
}

const codeInput = z.object({ language: z.enum(CODING_LANGUAGES), code: z.string().trim().min(1, "先写下代码").max(100000) });

/** Runs code on the judge service: each public sample, or every test case. Records nothing. */
export async function runCodeAction(input: unknown) {
  return authed(
    async (user) => {
      const { questionId, language, code, scope } = codeInput.extend({ questionId: id, scope: z.enum(["samples", "all"]) }).parse(input);
      return runOnJudge(user.id, questionId, language, code, scope);
    },
    { readOnly: true },
  );
}

/** Runs an answer once on the judge service with an input the learner typed (自定义输入). */
export async function runCustomCodeAction(input: unknown) {
  return authed(
    async (user) => {
      const { questionId, language, code, stdin } = codeInput.extend({ questionId: id, stdin: z.string().max(CODING_LIMITS.caseChars) }).parse(input);
      return runCustomOnJudge(user.id, questionId, language, code, stdin);
    },
    { readOnly: true },
  );
}

/** The test cases practice judges a coding item on, for judging it in the browser. */
export async function practiceCasesAction(sessionId: string, itemId: string) {
  return authed(
    async (user) =>
      withUser(user.id, async (tx) => {
        const [item] = await tx<{ questionId: string }[]>`
          SELECT question_id FROM practice_session_items WHERE ${tx.owner()} AND id = ${id.parse(itemId)} AND session_id = ${id.parse(sessionId)}`;
        if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
        return questionPracticeCases(tx, item.questionId);
      }),
    { readOnly: true },
  );
}

/**
 * Submits a coding answer in practice, judged on the first 60 % of the test cases. When the judge
 * service runs the language, the server judges it (and returns what each case printed); otherwise
 * the browser's result (from running the cases on the learner's device — always for SQL) is
 * recorded. The first accepted submission rates the question (see ./coding.ts).
 */
export async function submitCodeAction(input: unknown) {
  return authed(async (user) => {
    const data = codeInput
      .extend({
        sessionId: id,
        itemId: id,
        viewedAnswer: z.boolean(),
        hinted: z.boolean().optional(),
        requestId: id,
        expectedStateVersion: z.number().int().min(0),
        elapsedMs: elapsed,
        spentMs: elapsed,
        result: z
          .object({ verdict: z.enum(VERDICTS), passed: z.number().int().min(0), total: z.number().int().min(1).max(CODING_LIMITS.cases) })
          .refine((r) => r.passed <= r.total && (r.verdict === "AC") === (r.passed === r.total))
          .optional(),
      })
      .parse(input);
    const [item] = await withUser(user.id, (tx) => tx<{ questionId: string; answerKey: CodingKey | null }[]>`
      SELECT i.question_id, q.answer_key FROM practice_session_items i JOIN questions q ON q.id = i.question_id
      WHERE ${tx.owner("i")} AND i.id = ${data.itemId} AND i.session_id = ${data.sessionId}`);
    if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
    const route = judgeRoute("server", data.language, serverJudgeLanguages(), item.answerKey?.style);
    let result = data.result;
    let run: PracticeRun | undefined;
    if (route === "server") {
      // The judge runs outside the transaction (it may take minutes).
      run = await judgePractice(user.id, item.questionId, data.language, data.code);
      result = { verdict: run.verdict, passed: run.passed, total: run.total };
    }
    if (!result) throw new ActionFailure("VALIDATION", route ? "缺少判题结果。" : "这种语言在这里不能自动评测。");
    const res = await withUser(user.id, (tx) => submitCode(tx, user.id, { ...data, result: result!, judgedBy: route === "server" ? "server" : "browser" }));
    if (res.rated) revalidatePath("/today");
    return { ...res, ...(run?.cases ? { cases: run.cases } : {}), ...(run?.stuck ? { stuck: run.stuck } : {}) };
  });
}

/** 接着练: similar coding questions not yet accepted (shown when a session with coding ends). */
export async function nextCodingAction(sessionId: unknown) {
  return authed(
    async (user) => {
      const id = z.uuid().parse(sessionId);
      return withUser(user.id, (tx) => nextCodingQuestions(tx, id));
    },
    { readOnly: true },
  );
}
