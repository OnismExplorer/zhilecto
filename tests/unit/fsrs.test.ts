import { describe, expect, it } from "vitest";
import { FSRS_DEFAULT_WEIGHTS, initMemory, intervalDays, nextMemory, retrievability, validWeights } from "@/lib/review/fsrs";
import { schedulerConfig } from "@/lib/review/config";
import { calibrate, type ReviewEvent } from "@/lib/review/optimizer";
import { applyRating, DEFAULT_FSRS, describeInterval, type Rating, type ReviewState, type SchedulerConfig } from "@/lib/review/scheduler";

const now = new Date("2026-10-25T12:00:00.000Z");
const DAY = 86400;

function run(config: SchedulerConfig, ratings: Rating[], start: ReviewState | null = null) {
  let state = start;
  let t = now;
  return ratings.map((r) => {
    const res = applyRating(state, r, t, config);
    state = res.state;
    t = res.state.dueAt!;
    return res;
  });
}

describe("FSRS-4.5 memory model", () => {
  it("retrievability is 1 at review time, ~retention after the scheduled interval", () => {
    expect(retrievability(0, 5)).toBe(1);
    const s = 7;
    expect(retrievability(intervalDays(s, 0.9), s)).toBeCloseTo(0.9, 6);
    expect(intervalDays(s, 0.9)).toBeCloseTo(s, 6); // FSRS defines stability as the 90 % interval
  });

  it("initial stability follows the grade; a lapse lowers stability, a success raises it", () => {
    const w = FSRS_DEFAULT_WEIGHTS;
    expect(initMemory(w, 1).stability).toBeCloseTo(w[0]);
    expect(initMemory(w, 3).stability).toBeCloseTo(w[2]);
    const m = initMemory(w, 3);
    expect(nextMemory(w, m, 3, 4).stability).toBeGreaterThan(m.stability);
    expect(nextMemory(w, m, 1, 4).stability).toBeLessThan(m.stability);
    expect(nextMemory(w, m, 1, 4).difficulty).toBeGreaterThan(m.difficulty);
  });
});

describe("scheduler with FSRS", () => {
  it("first ratings: again → relearning step, hard → 1 day, good → ~4 days", () => {
    expect(applyRating(null, "again", now, DEFAULT_FSRS).intervalSeconds).toBe(10 * 60);
    expect(applyRating(null, "hard", now, DEFAULT_FSRS).intervalSeconds).toBe(1 * DAY);
    expect(applyRating(null, "good", now, DEFAULT_FSRS).intervalSeconds).toBe(4 * DAY);
    expect(applyRating(null, "good", now, DEFAULT_FSRS).algorithmVersion).toBe("fsrs-4.5");
  });

  it("consecutive successes grow intervals, capped by the maximum interval", () => {
    const days = run({ ...DEFAULT_FSRS, maximumDays: 60 }, ["good", "good", "good", "good", "good", "good"]).map((r) => r.intervalSeconds / DAY);
    for (let i = 1; i < days.length; i++) expect(days[i]).toBeGreaterThanOrEqual(days[i - 1]);
    expect(Math.max(...days)).toBe(60);
  });

  it("a higher desired retention schedules sooner", () => {
    const at = (retention: number) => run({ ...DEFAULT_FSRS, retention }, ["good", "good", "good"]).at(-1)!.intervalSeconds;
    expect(at(0.95)).toBeLessThan(at(0.9));
    expect(at(0.8)).toBeGreaterThan(at(0.9));
  });

  it("continues from a fixed-rule state without losing progress", () => {
    const fixedState: ReviewState = {
      lastRating: "good",
      familiarStreak: 3,
      reviewCount: 3,
      lastReviewedAt: new Date(now.getTime() - 7 * DAY * 1000),
      dueAt: now,
      stability: null,
      memoryDifficulty: null,
    };
    const res = applyRating(fixedState, "good", now, DEFAULT_FSRS);
    expect(res.intervalSeconds).toBeGreaterThan(7 * DAY);
    expect(res.state.stability).toBeGreaterThan(7);
    expect(res.state.familiarStreak).toBe(4);
  });
});

describe("custom fixed intervals and stored settings", () => {
  it("uses the personal ladder and steps", () => {
    const cfg = { kind: "fixed" as const, againMinutes: 5, hardHours: 12, goodDays: [2, 5] };
    expect(applyRating(null, "again", now, cfg).intervalSeconds).toBe(300);
    expect(applyRating(null, "hard", now, cfg).intervalSeconds).toBe(12 * 3600);
    expect(run(cfg, ["good", "good", "good"]).map((r) => r.intervalSeconds / DAY)).toEqual([2, 5, 5]);
    expect(applyRating(null, "good", now, cfg).algorithmVersion).toBe("fixed-custom");
  });

  it("falls back to defaults for missing or invalid stored parameters", () => {
    expect(schedulerConfig(null, null)).toMatchObject({ kind: "fixed", goodDays: [1, 3, 7, 14, 30] });
    expect(schedulerConfig("fsrs", { fsrs: { retention: 2 } })).toMatchObject({ kind: "fsrs", retention: 0.9 });
    expect(schedulerConfig("fsrs", { fsrs: { retention: 0.85, maximumDays: 100, againMinutes: 5, weights: null } })).toMatchObject({
      retention: 0.85,
      maximumDays: 100,
    });
    expect(validWeights([...FSRS_DEFAULT_WEIGHTS])).toBe(true);
    expect(validWeights([1, 2, 3])).toBe(false);
  });

  it("describes intervals in Chinese units", () => {
    expect(describeInterval(600)).toBe("10 分钟");
    expect(describeInterval(12 * 3600)).toBe("12 小时");
    expect(describeInterval(3 * DAY)).toBe("3 天");
    expect(describeInterval(90 * DAY)).toBe("3 个月");
  });
});

describe("personal calibration", () => {
  // Deterministic PRNG for reproducible synthetic histories.
  function rng(seed: number) {
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  }

  /** A learner who forgets much faster than the default model assumes. */
  function synthetic(items: number): ReviewEvent[] {
    const truth = FSRS_DEFAULT_WEIGHTS.map((v, i) => (i < 4 ? v / 3 : i === 8 ? v - 0.6 : v));
    const rand = rng(42);
    const events: ReviewEvent[] = [];
    for (let k = 0; k < items; k++) {
      let t = Date.UTC(2026, 0, 1) + k * 1000;
      let m = initMemory(truth, 3);
      events.push({ itemId: `q${k}`, rating: "good", at: new Date(t) });
      for (let n = 0; n < 5; n++) {
        const gap = 1 + Math.floor(rand() * 10); // days, as scheduled by some other rule
        t += gap * 86400_000;
        const recalled = rand() < retrievability(gap, m.stability);
        const grade = recalled ? (rand() < 0.3 ? 2 : 3) : 1;
        events.push({ itemId: `q${k}`, rating: (["again", "hard", "good"] as const)[grade - 1], at: new Date(t) });
        m = nextMemory(truth, m, grade, gap);
      }
    }
    return events;
  }

  it("refuses with too little history", () => {
    const res = calibrate(synthetic(5));
    expect(res).toMatchObject({ ok: false, reason: "not_enough_data" });
  });

  it("fits weights that predict held-out reviews better than the defaults", () => {
    const res = calibrate(synthetic(300), 60);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.lossAfter).toBeLessThan(res.lossBefore);
    expect(validWeights(res.weights)).toBe(true);
    // The fitted initial "good" stability moves towards the faster-forgetting truth.
    expect(res.weights[2]).toBeLessThan(FSRS_DEFAULT_WEIGHTS[2]);
  });
});
