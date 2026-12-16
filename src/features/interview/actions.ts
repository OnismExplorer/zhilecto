"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import {
  addFollowup,
  answerFollowup,
  deleteInterview,
  finishInterview,
  FOLLOWUPS_MAX,
  followupContext,
  rateAnswer,
  setFollowupFeedback,
  skipAnswer,
  startInput,
  startInterview,
} from "./service";
import { followupFeedback, nextFollowup } from "@/features/ai/interviewer";
import { LIMITS } from "@/lib/validation/limits";

export async function startInterviewAction(input: unknown) {
  return authed(async (user) => {
    const data = startInput.parse(input);
    const s = await withUser(user.id, (tx) => startInterview(tx, user.id, data));
    revalidatePath("/interview");
    return s;
  });
}

export async function skipAnswerAction(sessionId: string, answerId: string) {
  return authed(async (user) => withUser(user.id, (tx) => skipAnswer(tx, z.uuid().parse(sessionId), z.uuid().parse(answerId))));
}

export async function finishInterviewAction(sessionId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => finishInterview(tx, z.uuid().parse(sessionId)));
    revalidatePath("/interview");
  });
}

export async function rateAnswerAction(input: unknown) {
  return authed(async (user) => {
    const data = z.object({ answerId: z.uuid(), rating: z.enum(["again", "hard", "good"]), requestId: z.uuid() }).parse(input);
    const res = await withUser(user.id, (tx) => rateAnswer(tx, user.id, data));
    revalidatePath("/today");
    return res;
  });
}

export async function deleteInterviewAction(sessionId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deleteInterview(tx, z.uuid().parse(sessionId)));
    revalidatePath("/interview");
  });
}

/**
 * One step of the AI interviewer after an answer: records the reply to the open follow-up (text,
 * or null to skip it) if any, then asks the next follow-up — or, when the question is done
 * (limit reached or nothing more to ask), sums it up.
 */
export async function interviewerStepAction(sessionId: string, answerId: string, reply?: string | null) {
  return authed(async (user) => {
    const sid = z.uuid().parse(sessionId);
    const aid = z.uuid().parse(answerId);
    if (reply !== undefined) await withUser(user.id, (tx) => answerFollowup(tx, sid, aid, z.string().max(LIMITS.interviewAnswerMax).nullable().parse(reply)));
    const ctx = await withUser(user.id, (tx) => followupContext(tx, sid, aid));
    if (ctx.aiFeedback) return { kind: "done" as const, followups: ctx.followups, feedback: ctx.aiFeedback, remark: null };
    // Back on the page with a follow-up still open (a reload): ask it again.
    const open = ctx.followups.find((f) => f.status === "pending");
    if (open) return { kind: "followup" as const, followups: ctx.followups, feedback: null, remark: open.remark };
    if (ctx.followups.length < FOLLOWUPS_MAX) {
      const next = await nextFollowup(user.id, ctx);
      if (next.followup) {
        const followups = await withUser(user.id, (tx) => addFollowup(tx, sid, aid, { prompt: next.followup!, remark: next.remark }));
        return { kind: "followup" as const, followups, feedback: null, remark: next.remark };
      }
      const feedback = await followupFeedback(user.id, ctx);
      await withUser(user.id, (tx) => setFollowupFeedback(tx, aid, feedback));
      return { kind: "done" as const, followups: ctx.followups, feedback, remark: next.remark };
    }
    const feedback = await followupFeedback(user.id, ctx);
    await withUser(user.id, (tx) => setFollowupFeedback(tx, aid, feedback));
    return { kind: "done" as const, followups: ctx.followups, feedback, remark: null };
  });
}
