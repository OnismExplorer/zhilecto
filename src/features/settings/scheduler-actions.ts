"use server";

import { revalidatePath } from "next/cache";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { schedulerInput, type StoredSchedulerParams } from "@/lib/review/config";
import { calibrate, MIN_PREDICTIONS } from "@/lib/review/optimizer";
import type { Rating } from "@/lib/review/scheduler";

async function readParams(userId: string) {
  return withUser(userId, async (tx) => {
    const [p] = await tx<{ schedulerParams: StoredSchedulerParams | null }[]>`SELECT scheduler_params FROM profiles WHERE ${tx.owner()}`;
    return p?.schedulerParams ?? {};
  });
}

async function writeParams(userId: string, params: StoredSchedulerParams, kind?: "fixed" | "fsrs") {
  await withUser(userId, (tx) => tx`
    INSERT INTO profiles (owner_id, scheduler, scheduler_params) VALUES (${userId}, ${kind ?? "fixed"}, ${tx.json(params)})
    ON CONFLICT (owner_id) DO UPDATE SET
      scheduler = ${kind ? tx`EXCLUDED.scheduler` : tx`profiles.scheduler`},
      scheduler_params = EXCLUDED.scheduler_params, updated_at = ${tx.now}, version = profiles.version + 1`);
}

/** Saves the algorithm choice and its parameters. Existing due times are not recomputed. */
export async function saveSchedulerAction(input: unknown) {
  return authed(async (user) => {
    const { kind, ...data } = schedulerInput.parse(input);
    const params = await readParams(user.id);
    await writeParams(user.id, { ...params, [kind]: data }, kind);
    revalidatePath("/", "layout");
  });
}

export type CalibrationSummary =
  | { ok: true; reviews: number; items: number; lossBefore: number; lossAfter: number }
  | { ok: false; reason: "not_enough_data" | "no_improvement"; reviews: number; needed: number };

/** Fits personal FSRS weights to the most recent review history (see lib/review/optimizer.ts). */
export async function calibrateSchedulerAction() {
  return authed(async (user): Promise<CalibrationSummary> => {
    const logs = await withUser(user.id, (tx) => tx<{ questionId: string; rating: Rating; reviewedAt: Date }[]>`
      SELECT question_id, rating, reviewed_at FROM review_logs WHERE ${tx.owner()}
      ORDER BY reviewed_at DESC LIMIT 20000`);
    const result = calibrate(logs.map((l) => ({ itemId: l.questionId, rating: l.rating, at: l.reviewedAt })), 80);
    if (!result.ok) return { ok: false, reason: result.reason, reviews: result.reviews, needed: MIN_PREDICTIONS };
    const params = await readParams(user.id);
    const fsrs = { ...((params.fsrs as object) ?? {}), weights: result.weights };
    const calibration = {
      at: new Date().toISOString(),
      reviews: result.reviews,
      items: result.items,
      lossBefore: result.lossBefore,
      lossAfter: result.lossAfter,
    };
    await writeParams(user.id, { ...params, fsrs, calibration });
    revalidatePath("/manage/settings");
    return { ok: true, reviews: result.reviews, items: result.items, lossBefore: result.lossBefore, lossAfter: result.lossAfter };
  });
}

export async function resetCalibrationAction() {
  return authed(async (user) => {
    const { calibration: _c, ...params } = await readParams(user.id);
    await writeParams(user.id, { ...params, fsrs: { ...((params.fsrs as object) ?? {}), weights: null } });
    revalidatePath("/manage/settings");
  });
}
