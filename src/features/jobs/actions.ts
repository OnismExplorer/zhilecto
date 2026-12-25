"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser, type Tx } from "@/lib/db";
import { createJob, deleteJob, deleteRound, jobInput, linkPlan, moveJob, reviewRound, roundInput, roundReviewInput, saveRound, updateJob } from "./service";
import { STAGES } from "./stages";

const id = z.uuid();
const zone = async (tx: Tx) => (await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`)[0].timezone;

/** Runs a change of the signed-in account in its time zone and refreshes what shows it. */
const change = <T>(fn: (tx: Tx, userId: string, tz: string) => Promise<T>) =>
  authed(async (user) => {
    const res = await withUser(user.id, async (tx) => fn(tx, user.id, await zone(tx)));
    revalidatePath("/", "layout");
    return res;
  });

export async function createJobAction(input: unknown) {
  return change((tx, userId, tz) => createJob(tx, userId, jobInput.parse(input), tz));
}
export async function updateJobAction(jobId: string, version: number, input: unknown) {
  return change((tx, _, tz) => updateJob(tx, id.parse(jobId), z.number().int().parse(version), jobInput.parse(input), tz));
}
export async function moveJobAction(jobId: string, stage: string) {
  return change((tx, _, tz) => moveJob(tx, id.parse(jobId), z.enum(STAGES).parse(stage), tz));
}
export async function deleteJobAction(jobId: string) {
  return change((tx) => deleteJob(tx, id.parse(jobId)));
}
export async function linkPlanAction(jobId: string, planId: string | null) {
  return change((tx, _, tz) => linkPlan(tx, id.parse(jobId), id.nullable().parse(planId), tz));
}
export async function saveRoundAction(jobId: string, roundId: string | null, input: unknown) {
  return change((tx, userId, tz) => saveRound(tx, userId, id.parse(jobId), id.nullable().parse(roundId), roundInput.parse(input), tz));
}
export async function deleteRoundAction(roundId: string) {
  return change((tx, _, tz) => deleteRound(tx, id.parse(roundId), tz));
}
export async function reviewRoundAction(roundId: string, input: unknown) {
  return change((tx, userId, tz) => reviewRound(tx, userId, id.parse(roundId), roundReviewInput.parse(input), tz));
}
