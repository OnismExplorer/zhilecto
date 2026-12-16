import { retrievability } from "./fsrs";

/**
 * 面试冲刺 (pure part): how well each question of a plan is likely to be remembered on the
 * interview day, and how much to do each day until then.
 *
 * Recall on the day comes from the FSRS memory model: R(t, S) with t the days from the last
 * review to the interview day. Items scheduled before FSRS (no stability) get an estimate from
 * their current interval, as the scheduler does; questions never reviewed count as 0.
 */

/** A plan with an interview date this close (days) turns into a sprint. */
export const SPRINT_DAYS = 30;
/** Likely remembered on the day: at or above this recall. */
export const READY_RECALL = 0.9;
/** The last look (考前速览) is offered the day before and on the day itself. */
export const GLANCE_DAYS = 1;
export const GLANCE_MAX = 20;

const DAY_MS = 86400_000;

export type MemoryRow = { id: string; stability: number | null; lastReviewedAt: Date | null; dueAt: Date | null };
export type SprintItem = { id: string; recall: number; seen: boolean; reviewedToday: boolean };

/** Predicted recall of one question at `at` (0 when never reviewed). */
export function recallAt(row: MemoryRow, at: Date): number {
  if (!row.lastReviewedAt) return 0;
  const stability = row.stability && row.stability > 0 ? row.stability : row.dueAt ? Math.max(0.5, (row.dueAt.getTime() - row.lastReviewedAt.getTime()) / DAY_MS) : 1;
  return retrievability((at.getTime() - row.lastReviewedAt.getTime()) / DAY_MS, stability);
}

export function sprintItems(rows: MemoryRow[], interviewAt: Date, todayStart: Date): SprintItem[] {
  return rows.map((r) => ({
    id: r.id,
    recall: recallAt(r, interviewAt),
    seen: !!r.lastReviewedAt,
    reviewedToday: !!r.lastReviewedAt && r.lastReviewedAt.getTime() >= todayStart.getTime(),
  }));
}

export type SprintSummary = {
  total: number;
  /** Likely remembered on the day. */
  ready: number;
  /** Reviewed before, but likely fuzzy on the day. */
  atRisk: number;
  /** Never reviewed. */
  unseen: number;
  /** Average predicted recall on the day, 0–1 (never-reviewed questions count as 0). */
  recall: number;
  /** Plan questions reviewed today. */
  doneToday: number;
  /** Today's share: what still needs work spread evenly over the days left (today included). */
  todayTarget: number;
  /** What to practise next: not yet reviewed today and not ready, the least likely remembered first. */
  next: string[];
};

/**
 * `daysLeft` counts from today to the interview day (1 = tomorrow). Questions reviewed today are
 * done for today, so the rest is spread over the days left; the target therefore stays put while
 * the day goes on, instead of shrinking with every answer.
 */
export function summarizeSprint(items: SprintItem[], daysLeft: number): SprintSummary {
  const ready = items.filter((i) => i.recall >= READY_RECALL).length;
  const unseen = items.filter((i) => !i.seen).length;
  const doneToday = items.filter((i) => i.reviewedToday).length;
  const pending = items.filter((i) => !i.reviewedToday && i.recall < READY_RECALL).sort((a, b) => a.recall - b.recall || (a.id < b.id ? -1 : 1));
  const days = Math.max(1, daysLeft);
  return {
    total: items.length,
    ready,
    atRisk: items.length - ready - unseen,
    unseen,
    recall: items.length ? items.reduce((a, i) => a + i.recall, 0) / items.length : 0,
    doneToday,
    todayTarget: pending.length || doneToday ? Math.ceil((pending.length + doneToday) / days) : 0,
    next: pending.map((i) => i.id),
  };
}
