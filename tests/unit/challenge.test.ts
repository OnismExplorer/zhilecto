import { describe, expect, it } from "vitest";
import { aheadOf, clock, selfCompare, shareText, weekLabel, weekOf } from "@/features/challenges/rules";

describe("每周挑战规则", () => {
  it("names weeks by ISO week number, Monday first", () => {
    expect(weekOf("2026-12-10")).toBe("2026-12-07");
    expect(weekLabel("2026-12-07")).toBe("2026 年第 50 周");
    // The week of 1 January 2027 (a Friday) is still the last week of 2026.
    expect(weekLabel(weekOf("2027-01-01"))).toBe("2026 年第 53 周");
    expect(weekLabel("2027-01-04")).toBe("2027 年第 1 周");
  });

  it("compares as a share of the others, and only once there are enough of them", () => {
    const others = [
      { correct: 5, total: 5, elapsedMs: 60_000 },
      { correct: 3, total: 5, elapsedMs: 50_000 },
      { correct: 3, total: 5, elapsedMs: 90_000 },
      { correct: 1, total: 5, elapsedMs: 10_000 },
    ];
    // A smaller share right, or the same share but slower.
    expect(aheadOf({ correct: 3, total: 5, elapsedMs: 60_000 }, others)).toBe(50);
    expect(aheadOf({ correct: 5, total: 5, elapsedMs: 30_000 }, others)).toBe(100);
    expect(aheadOf({ correct: 5, total: 5, elapsedMs: 30_000 }, others.slice(0, 3))).toBeNull();
    // Earlier weeks with another number of questions compare by share: 3/4 beats 3/5.
    expect(aheadOf({ correct: 3, total: 4, elapsedMs: 99_000 }, others)).toBe(75);
  });

  it("compares with my own previous and best attempts", () => {
    const s = (correct: number, elapsedMs: number) => ({ correct, total: 5, elapsedMs });
    expect(selfCompare(s(3, 60_000), null, null)).toEqual({ first: true, delta: 0, faster: 0, personalBest: true });
    expect(selfCompare(s(4, 50_000), s(3, 80_000), s(4, 70_000))).toEqual({ first: false, delta: 1, faster: 30, personalBest: true });
    expect(selfCompare(s(3, 50_000), s(4, 40_000), s(5, 90_000))).toEqual({ first: false, delta: -1, faster: -10, personalBest: false });
  });

  it("shares squares, the score and the time, never the questions", () => {
    const text = shareText({ week: "2026-12-07", trackLabel: "后端", marks: ["right", "wrong", "blank", "right", "right"], correct: 3, total: 5, elapsedMs: 201_000, ahead: 62 }, "https://zl.test/challenge");
    expect(text).toBe("知拾 · 每周挑战 2026 年第 50 周（后端）\n🟩🟥⬜🟩🟩 3/5 · 用时 3:21\n超过了 62% 的参与者\nhttps://zl.test/challenge");
    expect(clock(59_600)).toBe("1:00");
  });
});
