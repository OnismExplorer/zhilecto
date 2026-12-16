import { describe, expect, it } from "vitest";
import {
  AGAIN_INTERVAL_SECONDS,
  applyRating,
  goodIntervalDays,
  HARD_INTERVAL_SECONDS,
  isDue,
  isNew,
  NEW_STATE,
  type ReviewState,
} from "@/lib/review/scheduler";

const now = new Date("2026-10-25T12:00:00.000Z");
const DAY = 86400_000;

function rateSeq(ratings: ("again" | "hard" | "good")[], start: ReviewState | null = null) {
  let state = start;
  let t = now;
  const out = [];
  for (const r of ratings) {
    const res = applyRating(state, r, t);
    out.push(res);
    state = res.state;
    t = new Date(t.getTime() + 1000);
  }
  return out;
}

describe("review rule v1", () => {
  it("again: resets streak and is due in 10 minutes", () => {
    const res = applyRating({ ...NEW_STATE, familiarStreak: 3, dueAt: now, reviewCount: 4, lastRating: "good" }, "again", now);
    expect(res.state.familiarStreak).toBe(0);
    expect(res.intervalSeconds).toBe(AGAIN_INTERVAL_SECONDS);
    expect(res.state.dueAt!.getTime() - now.getTime()).toBe(10 * 60_000);
    expect(res.state.reviewCount).toBe(5);
    expect(res.state.lastRating).toBe("again");
  });

  it("hard: resets streak and is due in exactly 24 hours", () => {
    const res = applyRating({ ...NEW_STATE, familiarStreak: 2, dueAt: now }, "hard", now);
    expect(res.state.familiarStreak).toBe(0);
    expect(res.intervalSeconds).toBe(HARD_INTERVAL_SECONDS);
    expect(res.state.dueAt!.getTime() - now.getTime()).toBe(DAY);
  });

  it("good: follows 1, 3, 7, 14, 30 days and then stays at 30", () => {
    const seq = rateSeq(["good", "good", "good", "good", "good", "good", "good"]);
    expect(seq.map((r) => r.intervalSeconds / 86400)).toEqual([1, 3, 7, 14, 30, 30, 30]);
    expect(seq.map((r) => r.state.familiarStreak)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(goodIntervalDays(100)).toBe(30);
  });

  it("good after again/hard starts from 1 day again", () => {
    const seq = rateSeq(["good", "good", "hard", "good", "again", "good"]);
    expect(seq.map((r) => r.intervalSeconds / 86400)).toEqual([1, 3, 1, 1, 10 / 1440, 1]);
  });

  it("reports wasNew only for the first effective rating (or after a reset)", () => {
    const [first, second] = rateSeq(["good", "good"]);
    expect(first.wasNew).toBe(true);
    expect(second.wasNew).toBe(false);
    // A reset state (due_at null) counts as new again.
    expect(applyRating({ ...NEW_STATE }, "hard", now).wasNew).toBe(true);
    expect(isNew(null)).toBe(true);
    expect(isNew({ ...NEW_STATE, dueAt: now })).toBe(false);
  });

  it("due is inclusive at the exact due instant (UTC)", () => {
    const state = { ...NEW_STATE, dueAt: new Date("2026-10-25T16:00:00.000Z") };
    expect(isDue(state, new Date("2026-10-25T15:59:59.999Z"))).toBe(false);
    expect(isDue(state, new Date("2026-10-25T16:00:00.000Z"))).toBe(true);
    expect(isDue({ ...NEW_STATE }, now)).toBe(false);
  });

  it("is independent of the display time zone (pure UTC arithmetic)", () => {
    const res = applyRating(null, "good", new Date("2026-03-08T06:30:00.000Z"));
    expect(res.state.dueAt!.toISOString()).toBe("2026-03-09T06:30:00.000Z");
  });
});
