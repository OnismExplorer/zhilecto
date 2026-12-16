import { describe, expect, it } from "vitest";
import { READY_RECALL, recallAt, sprintItems, summarizeSprint } from "@/lib/review/sprint";
import { dayDiff, winbackStageDue } from "@/features/engagement/absence";

const DAY = 86400_000;
const today = new Date("2026-12-10T00:00:00Z");

describe("面试冲刺", () => {
  it("predicts recall on the interview day from the memory model", () => {
    const at = new Date(today.getTime() + 5 * DAY);
    expect(recallAt({ id: "n", stability: null, lastReviewedAt: null, dueAt: null }, at)).toBe(0);
    // Stability 30 days, reviewed today: still well remembered in 5 days.
    expect(recallAt({ id: "s", stability: 30, lastReviewedAt: today, dueAt: null }, at)).toBeGreaterThan(READY_RECALL);
    // Stability 1 day: mostly gone by then.
    expect(recallAt({ id: "w", stability: 1, lastReviewedAt: today, dueAt: null }, at)).toBeLessThan(0.7);
    // Before FSRS: the current interval stands in for stability.
    const legacy = recallAt({ id: "l", stability: null, lastReviewedAt: today, dueAt: new Date(today.getTime() + 30 * DAY) }, at);
    expect(legacy).toBeCloseTo(recallAt({ id: "s", stability: 30, lastReviewedAt: today, dueAt: null }, at), 6);
  });

  it("spreads what still needs work over the days left, weakest first, and keeps today's target steady", () => {
    const at = new Date(today.getTime() + 4 * DAY);
    const yesterday = new Date(today.getTime() - DAY);
    const rows = [
      { id: "ready", stability: 100, lastReviewedAt: yesterday, dueAt: null },
      { id: "fuzzy", stability: 2, lastReviewedAt: yesterday, dueAt: null },
      { id: "faded", stability: 0.5, lastReviewedAt: yesterday, dueAt: null },
      ...["n1", "n2", "n3", "n4", "n5"].map((id) => ({ id, stability: null, lastReviewedAt: null, dueAt: null })),
    ];
    const s = summarizeSprint(sprintItems(rows, at, today), 4);
    expect(s).toMatchObject({ total: 8, ready: 1, atRisk: 2, unseen: 5, doneToday: 0, todayTarget: 2 });
    expect(s.next.slice(0, 5)).toEqual(["n1", "n2", "n3", "n4", "n5"]);
    expect(s.next.slice(5)).toEqual(["faded", "fuzzy"]);
    expect(s.recall).toBeGreaterThan(0);
    expect(s.recall).toBeLessThan(0.3);

    // Two of them practised today: done for today, and the target does not move.
    const later = rows.map((r) => (r.id === "n1" || r.id === "n2" ? { ...r, stability: 3.7, lastReviewedAt: new Date(today.getTime() + 3600_000) } : r));
    const after = summarizeSprint(sprintItems(later, at, today), 4);
    expect(after).toMatchObject({ doneToday: 2, todayTarget: 2 });
    expect(after.next).not.toContain("n1");

    // The day itself counts as one day; nothing left means nothing to do.
    expect(summarizeSprint(sprintItems(rows, at, today), 0).todayTarget).toBe(7);
    expect(summarizeSprint(sprintItems([rows[0]], at, today), 3)).toMatchObject({ todayTarget: 0, next: [] });
  });
});

describe("唤回提醒", () => {
  it("counts whole days and sends each step once, skipping to the latest one reached", () => {
    expect(dayDiff("2026-12-01", "2026-12-04")).toBe(3);
    expect(dayDiff("2026-02-28", "2026-03-01")).toBe(1);
    expect(winbackStageDue(2, 0)).toBeNull();
    expect(winbackStageDue(3, 0)).toBe(1);
    expect(winbackStageDue(5, 1)).toBeNull();
    expect(winbackStageDue(7, 1)).toBe(2);
    expect(winbackStageDue(10, 0)).toBe(2);
    expect(winbackStageDue(14, 2)).toBe(3);
    expect(winbackStageDue(60, 3)).toBeNull();
  });
});
