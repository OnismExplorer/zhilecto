import "server-only";
import type { Tx } from "@/lib/db";
import { award } from "@/features/points/service";
import { POINTS } from "@/features/points/catalog";

/**
 * Called when an exam is graded (submitted, or closed when its time ran out): if it is a 每周挑战
 * attempt, its result is recorded, and finishing in its own week (with something answered) earns
 * the participation points — the same whatever the score, so nothing is gained by cheating.
 */
export async function settleChallenge(tx: Tx, ownerId: string, examId: string) {
  const [entry] = await tx<{ week: string; track: string; counted: boolean }[]>`
    SELECT week, track, counted FROM challenge_entries WHERE exam_id = ${examId} AND user_id = ${ownerId} AND submitted_at IS NULL`;
  if (!entry) return;
  const [r] = await tx<{ total: number; answered: number; correct: number | null; elapsedMs: number | null }[]>`
    SELECT count(i.id) AS total, count(i.response) AS answered, sum(CASE WHEN i.is_correct THEN 1 ELSE 0 END) AS correct, max(e.elapsed_ms) AS elapsed_ms
    FROM exam_items i JOIN exams e ON e.id = i.exam_id WHERE ${tx.owner("i")} AND i.exam_id = ${examId}`;
  await tx`
    UPDATE challenge_entries SET submitted_at = ${tx.now}, correct = ${Number(r?.correct ?? 0)}, total = ${Number(r?.total ?? 0)},
      elapsed_ms = ${Number(r?.elapsedMs ?? 0)}
    WHERE week = ${entry.week} AND track = ${entry.track} AND user_id = ${ownerId}`;
  // An attempt left to time out with nothing answered is recorded, but earns nothing.
  if (Boolean(entry.counted) && Number(r?.answered ?? 0) > 0) await award(tx, ownerId, "weekly_challenge", `${entry.week}:${entry.track}`, POINTS.weeklyChallenge);
}
