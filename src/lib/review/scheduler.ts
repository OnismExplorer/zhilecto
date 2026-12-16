/**
 * Review scheduling (GOAL §8). Pure: takes the current state, a rating, the server time and the
 * user's scheduler settings; returns the next state.
 *
 *  - "fixed" (default, rule v1): explainable fixed intervals — again 10 min, hard 24 h,
 *    good 1/3/7/14/30 days by consecutive "good" count. The steps can be personalised.
 *  - "fsrs": the FSRS-4.5 memory model (fsrs.ts) targeting a desired retention, optionally with
 *    weights calibrated from the user's own history.
 *
 * Neither is a guarantee of memory; "good" is a self-assessment, not mastery.
 */
import { elapsedDaysBetween, FSRS_DEFAULT_WEIGHTS, initMemory, intervalDays, nextMemory, type Grade, type Memory } from "./fsrs";

export const ALGORITHM_VERSION = "fixed-v1";

export const RATINGS = ["again", "hard", "good"] as const;
export type Rating = (typeof RATINGS)[number];

export const RATING_LABEL: Record<Rating, string> = { again: "不会", hard: "模糊", good: "熟悉" };

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const AGAIN_INTERVAL_SECONDS = 10 * MINUTE;
export const HARD_INTERVAL_SECONDS = DAY;
/** Interval (days) by consecutive "good" count: 1st → 1 day, 2nd → 3 days … then 30 days. */
export const GOOD_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

export type FixedConfig = { kind: "fixed"; againMinutes: number; hardHours: number; goodDays: number[] };
export type FsrsConfig = {
  kind: "fsrs";
  /** Desired probability of recalling an item when it comes due (0.70–0.97). */
  retention: number;
  maximumDays: number;
  /** Relearning step after "again" (FSRS-4.5 has no short-term model). */
  againMinutes: number;
  /** null = the published default weights. */
  weights: number[] | null;
};
export type SchedulerConfig = FixedConfig | FsrsConfig;

export const DEFAULT_FIXED: FixedConfig = { kind: "fixed", againMinutes: 10, hardHours: 24, goodDays: [...GOOD_INTERVAL_DAYS] };
export const DEFAULT_FSRS: FsrsConfig = { kind: "fsrs", retention: 0.9, maximumDays: 365, againMinutes: 10, weights: null };

export type ReviewState = {
  lastRating: Rating | null;
  familiarStreak: number;
  reviewCount: number;
  lastReviewedAt: Date | null;
  dueAt: Date | null;
  stability?: number | null;
  memoryDifficulty?: number | null;
};

export const NEW_STATE: ReviewState = {
  lastRating: null,
  familiarStreak: 0,
  reviewCount: 0,
  lastReviewedAt: null,
  dueAt: null,
  stability: null,
  memoryDifficulty: null,
};

/** A question is "new" until its first effective rating (or again after a progress reset). */
export function isNew(state: ReviewState | null): boolean {
  return !state || state.dueAt === null;
}

export function goodIntervalDays(streak: number, ladder: readonly number[] = GOOD_INTERVAL_DAYS): number {
  const idx = Math.min(Math.max(streak, 1), ladder.length) - 1;
  return ladder[idx];
}

export function algorithmVersion(config: SchedulerConfig): string {
  if (config.kind === "fsrs") return config.weights ? "fsrs-4.5-personal" : "fsrs-4.5";
  const isDefault =
    config.againMinutes === DEFAULT_FIXED.againMinutes &&
    config.hardHours === DEFAULT_FIXED.hardHours &&
    config.goodDays.join(",") === DEFAULT_FIXED.goodDays.join(",");
  return isDefault ? ALGORITHM_VERSION : "fixed-custom";
}

const GRADE: Record<Rating, Grade> = { again: 1, hard: 2, good: 3 };

/**
 * Memory state before this review. Items scheduled by the fixed rule (or restored without FSRS
 * fields) get an estimate from their current interval so switching algorithms keeps progress.
 */
function priorMemory(prev: ReviewState, w: readonly number[]): Memory | null {
  if (isNew(prev)) return null;
  if (prev.stability && prev.memoryDifficulty) return { stability: prev.stability, difficulty: prev.memoryDifficulty };
  const intervalDaysSoFar = prev.lastReviewedAt && prev.dueAt ? (prev.dueAt.getTime() - prev.lastReviewedAt.getTime()) / 86400_000 : 1;
  return { stability: Math.max(0.5, intervalDaysSoFar), difficulty: initMemory(w, 3).difficulty };
}

export type RatingOutcome = { state: ReviewState; intervalSeconds: number; wasNew: boolean; algorithmVersion: string };

export function applyRating(current: ReviewState | null, rating: Rating, now: Date, config: SchedulerConfig = DEFAULT_FIXED): RatingOutcome {
  const prev = current ?? NEW_STATE;
  const streak = rating === "good" ? prev.familiarStreak + 1 : 0;
  let intervalSeconds: number;
  let stability = prev.stability ?? null;
  let memoryDifficulty = prev.memoryDifficulty ?? null;

  if (config.kind === "fixed") {
    // The fixed rule keeps no memory model; FSRS re-estimates from the interval if enabled later.
    stability = null;
    memoryDifficulty = null;
    switch (rating) {
      case "again":
        intervalSeconds = config.againMinutes * MINUTE;
        break;
      case "hard":
        intervalSeconds = config.hardHours * HOUR;
        break;
      case "good":
        intervalSeconds = goodIntervalDays(streak, config.goodDays) * DAY;
        break;
      default: {
        const never: never = rating;
        throw new Error(`unknown rating ${String(never)}`);
      }
    }
  } else {
    const w = config.weights ?? FSRS_DEFAULT_WEIGHTS;
    const g = GRADE[rating];
    const before = priorMemory(prev, w);
    const after = before
      ? nextMemory(w, before, g, prev.lastReviewedAt ? elapsedDaysBetween(prev.lastReviewedAt, now) : 0)
      : initMemory(w, g);
    stability = after.stability;
    memoryDifficulty = after.difficulty;
    if (rating === "again") {
      intervalSeconds = config.againMinutes * MINUTE;
    } else {
      const days = Math.min(config.maximumDays, Math.max(1, Math.round(intervalDays(after.stability, config.retention))));
      intervalSeconds = days * DAY;
    }
  }
  intervalSeconds = Math.round(intervalSeconds);
  return {
    wasNew: isNew(current),
    intervalSeconds,
    algorithmVersion: algorithmVersion(config),
    state: {
      lastRating: rating,
      familiarStreak: streak,
      reviewCount: prev.reviewCount + 1,
      lastReviewedAt: now,
      dueAt: new Date(now.getTime() + intervalSeconds * 1000),
      stability,
      memoryDifficulty,
    },
  };
}

export function isDue(state: ReviewState | null, now: Date): boolean {
  return !!state?.dueAt && state.dueAt.getTime() <= now.getTime();
}

/** Human-readable interval for previews ("10 分钟", "3 天"). */
export function describeInterval(seconds: number): string {
  if (seconds < HOUR) return `${Math.round(seconds / MINUTE)} 分钟`;
  if (seconds < DAY) return `${Math.round(seconds / HOUR)} 小时`;
  const days = Math.round(seconds / DAY);
  if (days < 60) return `${days} 天`;
  if (days < 730) return `${Math.round(days / 30)} 个月`;
  return `${(days / 365).toFixed(1)} 年`;
}
