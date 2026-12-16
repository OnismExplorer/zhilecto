import "server-only";
import { bumpActivity } from "@/features/engagement/service";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { schedulerConfig } from "@/lib/review/config";
import { applyRating, type Rating, type ReviewState, type SchedulerConfig } from "@/lib/review/scheduler";

export async function loadSchedulerConfig(tx: Tx): Promise<SchedulerConfig> {
  const [p] = await tx<{ scheduler: string; schedulerParams: unknown }[]>`
    SELECT scheduler, scheduler_params FROM profiles WHERE ${tx.owner()}`;
  return schedulerConfig(p?.scheduler, p?.schedulerParams);
}

export type RecordedRating = { nextDueAt: Date; stateVersion: number; intervalSeconds: number };

type StateRow = ReviewState & { version: number };

/**
 * Writes one rating for a question: version-checked state update + log row, in the caller's
 * transaction. `reviewedAt` defaults to the transaction time; offline sync passes the (validated)
 * time the rating was made on the device.
 */
export async function recordQuestionRating(
  tx: Tx,
  ownerId: string,
  input: {
    questionId: string;
    rating: Rating;
    requestId: string;
    expectedStateVersion: number;
    source: "practice" | "offline" | "interview";
    sessionItemId?: string | null;
    reviewedAt?: Date;
    config?: SchedulerConfig;
  },
): Promise<RecordedRating> {
  const [current] = await tx<StateRow[]>`
    SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty, version
    FROM review_states WHERE ${tx.owner()} AND question_id = ${input.questionId}${tx.forUpdate()}`;
  if ((current?.version ?? 0) !== input.expectedStateVersion) {
    throw new ActionFailure("CONFLICT", "此题进度已更新（可能在另一台设备上）。刷新后再决定是否重新练习。", {
      reason: "STATE_VERSION",
    });
  }
  const at = input.reviewedAt ?? tx.now;
  const config = input.config ?? (await loadSchedulerConfig(tx));
  const next = applyRating(current ?? null, input.rating, at, config);
  const [state] = await tx<{ version: number }[]>`
    INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at,
      stability, memory_difficulty, version, updated_at)
    VALUES (${input.questionId}, ${ownerId}, ${next.state.lastRating}, ${next.state.familiarStreak}, ${next.state.reviewCount},
      ${next.state.lastReviewedAt}, ${next.state.dueAt}, ${next.state.stability ?? null}, ${next.state.memoryDifficulty ?? null},
      1, ${tx.now})
    ON CONFLICT (question_id) DO UPDATE SET
      last_rating = EXCLUDED.last_rating, familiar_streak = EXCLUDED.familiar_streak,
      review_count = EXCLUDED.review_count, last_reviewed_at = EXCLUDED.last_reviewed_at,
      due_at = EXCLUDED.due_at, stability = EXCLUDED.stability, memory_difficulty = EXCLUDED.memory_difficulty,
      version = review_states.version + 1, updated_at = EXCLUDED.updated_at
    RETURNING version`;
  await tx`
    INSERT INTO review_logs (owner_id, question_id, rating, reviewed_at, previous_due_at, next_due_at, interval_seconds,
      familiar_streak, was_new, algorithm_version, request_id, session_item_id, source, stability, memory_difficulty)
    VALUES (${ownerId}, ${input.questionId}, ${input.rating}, ${at}, ${current?.dueAt ?? null}, ${next.state.dueAt},
      ${next.intervalSeconds}, ${next.state.familiarStreak}, ${next.wasNew}, ${next.algorithmVersion}, ${input.requestId},
      ${input.sessionItemId ?? null}, ${input.source}, ${next.state.stability ?? null}, ${next.state.memoryDifficulty ?? null})`;
  await bumpActivity(tx, ownerId, 1, at);
  return { nextDueAt: next.state.dueAt!, stateVersion: state.version, intervalSeconds: next.intervalSeconds };
}
