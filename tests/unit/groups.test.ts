import { describe, expect, it } from "vitest";
import { dayTally, quorum, resting, togetherStreak, weekCount, weeklyGoal, type MemberDays } from "@/features/groups/together";
import { shiftDay } from "@/features/engagement/streak";

const TODAY = "2026-12-10"; // a Thursday
const d = (n: number) => shiftDay(TODAY, n);
const member = (joined: number, studied: number[], rest: number[] = []): MemberDays => {
  const days = new Set([...studied, ...rest].map(d));
  return { joinedDay: d(joined), studied: (day) => days.has(day) };
};

describe("学习小组规则", () => {
  it("needs at least two, and half of a bigger group, to count a day as together", () => {
    expect([1, 2, 3, 4, 5, 6].map(quorum)).toEqual([2, 2, 2, 2, 3, 3]);
    const six = [member(-30, [0]), member(-30, [0]), member(-30, []), member(-30, []), member(-30, []), member(-30, [])];
    expect(dayTally(six, TODAY)).toEqual({ present: 6, studied: 2, needed: 3 });
  });

  it("counts days in a row, from yesterday while today is still open, and lets a rest day count", () => {
    const pair = [member(-10, [0, -1, -2], [-3]), member(-10, [0, -1, -2, -3])];
    expect(togetherStreak(pair, TODAY)).toBe(4);
    // Today not yet done by both: the run up to yesterday still stands.
    const open = [member(-10, [-1, -2]), member(-10, [0, -1, -2])];
    expect(togetherStreak(open, TODAY)).toBe(2);
    // One person missing a day in a group of five does not break it (three of five studied).
    const five = [member(-10, [0, -1]), member(-10, [0, -1]), member(-10, [0, -1]), member(-10, [0]), member(-10, [-1])];
    expect(togetherStreak(five, TODAY)).toBe(2);
  });

  it("does not count days before the second member joined", () => {
    const g = [member(-10, [0, -1, -2, -3]), member(-1, [0, -1, -2, -3])];
    expect(togetherStreak(g, TODAY)).toBe(2);
    expect(togetherStreak([member(-10, [0, -1])], TODAY)).toBe(0);
  });

  it("leaves resting members out of the weekly target, and counts this week only", () => {
    const counts = (entries: [number, number][]) => new Map(entries.map(([day, n]) => [d(day), n]));
    const a = { joinedDay: d(-30), counts: counts([[0, 5], [-3, 4], [-4, 100]]) }; // -4 is last week's Sunday
    const away = { joinedDay: d(-30), counts: counts([[-8, 9]]) };
    const fresh = { joinedDay: d(-2), counts: counts([]) };
    expect(weekCount(a.counts, TODAY)).toBe(9);
    expect(resting(away, TODAY)).toBe(true);
    expect(resting(fresh, TODAY)).toBe(false);
    expect(weeklyGoal([a, away, fresh], TODAY, 30)).toEqual({ target: 60, done: 9, active: 2, weekStart: "2026-12-07" });
  });
});
