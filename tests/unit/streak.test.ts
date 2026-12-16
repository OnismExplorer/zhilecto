import { describe, expect, it } from "vitest";
import { bestStreak, currentStreak, settleRestDays, weekStart } from "@/features/engagement/streak";

const activeOn = (days: string[]) => {
  const set = new Set(days);
  return (d: string) => set.has(d);
};

describe("streaks with rest days", () => {
  it("counts active days and lets rest days bridge without counting", () => {
    const active = activeOn(["2026-11-10", "2026-11-11", "2026-11-13"]);
    expect(currentStreak(active, new Set(), "2026-11-13")).toBe(1);
    expect(currentStreak(active, new Set(["2026-11-12"]), "2026-11-13")).toBe(3);
    // Today not yet studied: the streak ending yesterday still stands.
    expect(currentStreak(active, new Set(["2026-11-12"]), "2026-11-14")).toBe(3);
    expect(bestStreak(["2026-11-10", "2026-11-11", "2026-11-13"], new Set(["2026-11-12"]))).toBe(3);
    expect(bestStreak(["2026-11-10", "2026-11-11", "2026-11-13"], new Set())).toBe(2);
  });

  it("weeks start on Monday", () => {
    expect(weekStart("2026-11-16")).toBe("2026-11-16"); // Monday
    expect(weekStart("2026-11-22")).toBe("2026-11-16"); // Sunday
  });

  it("grants one card a week up to two, without taking away cards from rewards", () => {
    const base = { today: "2026-11-16", active: activeOn([]), rest: new Set<string>(), lastActive: null };
    expect(settleRestDays({ ...base, cards: 0, grantedWeek: null })).toMatchObject({ cards: 1, grantedWeek: "2026-11-16" });
    expect(settleRestDays({ ...base, cards: 1, grantedWeek: "2026-11-09" }).cards).toBe(2);
    expect(settleRestDays({ ...base, cards: 2, grantedWeek: "2026-11-09" }).cards).toBe(2);
    expect(settleRestDays({ ...base, cards: 4, grantedWeek: "2026-11-09" }).cards).toBe(4);
    expect(settleRestDays({ ...base, cards: 1, grantedWeek: "2026-11-16" }).cards).toBe(1);
  });

  it("covers the missed days when the cards suffice and the streak is worth keeping", () => {
    const active = activeOn(["2026-11-12", "2026-11-13", "2026-11-14"]);
    const settle = (today: string, cards: number) =>
      settleRestDays({ today, active, rest: new Set(), cards, grantedWeek: weekStart(today), lastActive: "2026-11-14" });
    // Missed only yesterday: one card.
    expect(settle("2026-11-16", 1)).toEqual({ cards: 0, grantedWeek: "2026-11-16", newRest: ["2026-11-15"] });
    // Missed two days with one card: not enough, nothing spent.
    expect(settle("2026-11-17", 1)).toEqual({ cards: 1, grantedWeek: "2026-11-16", newRest: [] });
    expect(settle("2026-11-17", 2).newRest).toEqual(["2026-11-15", "2026-11-16"]);
    // Studied yesterday: nothing to cover.
    expect(settle("2026-11-15", 2).newRest).toEqual([]);
    // A one-day streak is not worth a card.
    const single = settleRestDays({ today: "2026-11-16", active: activeOn(["2026-11-14"]), rest: new Set(), cards: 2, grantedWeek: "2026-11-16", lastActive: "2026-11-14" });
    expect(single.newRest).toEqual([]);
  });
});
