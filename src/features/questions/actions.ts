"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { CODING_LIMITS, EXECUTE_CHUNK } from "@/lib/coding-task";
import { CODING_LANGUAGES } from "@/lib/question-types";
import { aiEnabled } from "@/features/ai/client";
import { executeOnJudge, serverJudgeLanguages } from "./coding-judge";
import { withUser } from "@/lib/db";
import { questionInput, tagName, topicName } from "@/lib/validation/schemas";
import { NOTE_MAX, saveQuestionNote } from "./notes";
import {
  bulkUpdateQuestions,
  createQuestion,
  resetProgress,
  savePersonalAnswer,
  searchQuestionsForPicker,
  setArchived,
  setQuestionStarred,
  updateQuestion,
} from "./service";

const id = z.uuid();

export async function createQuestionAction(input: unknown) {
  return authed(async (user) => {
    const data = questionInput.parse(input);
    const row = await withUser(user.id, (tx) => createQuestion(tx, user.id, data));
    revalidatePath("/", "layout");
    return row;
  });
}

export async function updateQuestionAction(questionId: string, expectedVersion: number, input: unknown) {
  return authed(async (user) => {
    const data = questionInput.parse(input);
    const res = await withUser(user.id, (tx) =>
      updateQuestion(tx, user.id, id.parse(questionId), z.number().int().parse(expectedVersion), data),
    );
    revalidatePath("/", "layout");
    return res;
  });
}

export async function setQuestionArchivedAction(questionId: string, archived: boolean) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setArchived(tx, id.parse(questionId), archived));
    revalidatePath("/", "layout");
  });
}

export async function resetProgressAction(questionId: string) {
  return authed(async (user) => {
    const changed = await withUser(user.id, (tx) => resetProgress(tx, user.id, id.parse(questionId)));
    revalidatePath("/", "layout");
    return { changed };
  });
}

export async function savePersonalAnswerAction(questionId: string, expectedVersion: number, text: string) {
  return authed(async (user) => {
    const body = z.string().max(100_000, "我的回答过长").parse(text.replace(/\r\n?/g, "\n"));
    return withUser(user.id, (tx) =>
      savePersonalAnswer(tx, id.parse(questionId), z.number().int().parse(expectedVersion), body),
    );
  });
}

/** Saves (or, when empty, removes) my note on a question. */
export async function saveQuestionNoteAction(questionId: string, text: string) {
  return authed(async (user) => {
    const body = z.string().max(NOTE_MAX, `笔记最多 ${NOTE_MAX} 字`).parse(text);
    return withUser(user.id, (tx) => saveQuestionNote(tx, user.id, id.parse(questionId), body));
  });
}

export async function searchQuestionsAction(query: string) {
  return authed(async (user) =>
    withUser(user.id, (tx) => searchQuestionsForPicker(tx, z.string().max(100).parse(query))),
    { readOnly: true },
  );
}

export async function setQuestionStarredAction(questionId: string, starred: boolean) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setQuestionStarred(tx, id.parse(questionId), z.boolean().parse(starred)));
    revalidatePath("/questions");
  });
}

const bulkInput = z.object({
  ids: z.array(z.uuid()).min(1, "请先选择题目").max(500),
  change: z.discriminatedUnion("op", [
    z.object({ op: z.enum(["archive", "unarchive", "star", "unstar", "delete"]) }),
    z.object({ op: z.literal("topic"), topic: topicName }),
    z.object({ op: z.literal("addTags"), tags: z.array(tagName.refine((t) => t.length > 0)).min(1).max(10) }),
    z.object({ op: z.literal("removeTags"), tags: z.array(z.string().trim().min(1).max(30)).min(1).max(10) }),
  ]),
});

export async function bulkQuestionsAction(input: unknown) {
  return authed(async (user) => {
    const { ids, change } = bulkInput.parse(input);
    const changed = await withUser(user.id, (tx) => bulkUpdateQuestions(tx, user.id, ids, change));
    revalidatePath("/questions");
    return { changed };
  });
}

/** What the test case tools can use: languages the judge service runs, and whether AI is set up. */
export async function caseToolsAction() {
  return authed(async (user) => ({ judgeLanguages: serverJudgeLanguages(), ai: await aiEnabled(user.id) }), { readOnly: true });
}

/** Runs a reference solution on the judge service and returns its output for each input. Records nothing. */
export async function executeCasesAction(input: unknown) {
  return authed(
    async () => {
      const data = z
        .object({
          language: z.enum(CODING_LANGUAGES),
          code: z.string().trim().min(1, "先写下参考解答").max(100000),
          stdins: z.array(z.string().max(CODING_LIMITS.caseChars)).min(1).max(EXECUTE_CHUNK),
          timeLimitMs: z.number().int().min(100).max(10000),
          memoryLimitMb: z.number().int().min(16).max(500),
        })
        .parse(input);
      if (!serverJudgeLanguages().includes(data.language)) throw new ActionFailure("VALIDATION", "判题服务不支持这种语言。");
      return executeOnJudge(data.language, data.code, data.stdins, data);
    },
    { readOnly: true },
  );
}
