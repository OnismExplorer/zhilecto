"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { ActionFailure } from "@/lib/action-failure";
import { withUser } from "@/lib/db";
import { LIMITS } from "@/lib/validation/limits";
import { nextTurn, readResume, talkReport } from "@/features/ai/resume";
import { answered } from "./shared";
import { answerTurn, askTurn, deleteResume, deleteTalk, draftTalk, finishTalk, getResume, resumeInput, saveResume, setProjects, startTalk, talkContext, talkInput } from "./service";

const id = z.uuid();
const HOME = "/interview/resume";

/** Finds the projects of a saved résumé. A failure leaves the résumé as it is: `problem` says why. */
async function findProjects(userId: string, resumeId: string): Promise<{ projects: number; problem: string | null }> {
  try {
    const { content } = await withUser(userId, (tx) => getResume(tx, resumeId));
    const projects = await readResume(userId, content);
    await withUser(userId, (tx) => setProjects(tx, resumeId, content, projects));
    return { projects: projects.length, problem: null };
  } catch (err) {
    if (err instanceof ActionFailure) return { projects: 0, problem: err.message };
    throw err;
  }
}

export async function saveResumeAction(resumeId: string | null, input: unknown) {
  return authed(async (user) => {
    const saved = await withUser(user.id, (tx) => saveResume(tx, user.id, id.nullable().parse(resumeId), resumeInput.parse(input)));
    const found = saved.read ? await findProjects(user.id, saved.id) : { projects: 0, problem: null };
    revalidatePath(HOME);
    return { id: saved.id, ...found };
  });
}
export async function readResumeAction(resumeId: string) {
  return authed(async (user) => {
    const found = await findProjects(user.id, id.parse(resumeId));
    revalidatePath(HOME);
    return found;
  });
}
export async function deleteResumeAction(resumeId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deleteResume(tx, id.parse(resumeId)));
    revalidatePath(HOME);
  });
}

export async function startTalkAction(input: unknown) {
  return authed(async (user) => {
    const talk = await withUser(user.id, (tx) => startTalk(tx, user.id, talkInput.parse(input)));
    revalidatePath(HOME);
    return talk;
  });
}

/**
 * One step: records the reply to question `n` (null: skipped) if there is one, then asks the next.
 * Once the last one is dealt with nothing is added, and the page ends the conversation.
 */
export async function talkStepAction(talkId: string, reply?: { n: number; text: string | null }) {
  return authed(async (user) => {
    const tid = id.parse(talkId);
    if (reply) {
      const { n, text } = z.object({ n: z.number().int().min(0), text: z.string().max(LIMITS.interviewAnswerMax).nullable() }).parse(reply);
      await withUser(user.id, (tx) => answerTurn(tx, tid, n, text));
    }
    const talk = await withUser(user.id, (tx) => talkContext(tx, tid));
    if (talk.turns.length >= talk.depth || talk.turns.some((t) => t.status === "pending")) return talk.turns;
    const next = await nextTurn(user.id, talk);
    return withUser(user.id, (tx) => askTurn(tx, tid, next));
  });
}

/** Ends a conversation and sums it up (nothing to sum up when no question was answered). */
export async function finishTalkAction(talkId: string) {
  return authed(async (user) => {
    const tid = id.parse(talkId);
    const talk = await withUser(user.id, (tx) => talkContext(tx, tid));
    const report = answered(talk.turns) ? await talkReport(user.id, talk) : null;
    await withUser(user.id, (tx) => finishTalk(tx, tid, report));
    revalidatePath(HOME);
  });
}
export async function deleteTalkAction(talkId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deleteTalk(tx, id.parse(talkId)));
    revalidatePath(HOME);
  });
}
export async function draftTalkAction(talkId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => draftTalk(tx, user.id, id.parse(talkId)));
    revalidatePath(HOME, "layout");
  });
}
