import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";
import { gardenCard, publicCard, shareCard } from "@/features/share/service";
import { markTourSeen, parseSeen, resetTours } from "@/features/onboarding/service";
import { streakAtStake } from "@/features/engagement/reminders";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("拾光花园 card", () => {
  it("counts a past month as the calendar does, with the account's plant, and is shared once per month", async () => {
    const u = await createUser();
    expect(await withUser(u, (tx) => gardenCard(tx, u, "2026-02"))).toBeNull();
    await withAdmin(async (tx) => {
      await tx`UPDATE profiles SET daily_goal = 5, plant_kind = 'sakura' WHERE owner_id = ${u}`;
      // February 2026 starts on a Sunday: Monday the 2nd to Sunday the 8th all studied.
      const days: [string, number][] = [["2026-02-01", 2], ["2026-02-02", 5], ["2026-02-03", 10], ["2026-02-04", 1], ["2026-02-05", 6], ["2026-02-06", 3], ["2026-02-07", 1], ["2026-02-08", 12], ["2026-02-10", 4]];
      for (const [day, count] of days) await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${day}, ${count})`;
      await tx`INSERT INTO rest_days (owner_id, day) VALUES (${u}, '2026-02-09')`;
    }, u);
    const g = await withUser(u, (tx) => gardenCard(tx, u, "2026-02"));
    expect(g).toMatchObject({ kind: "garden", month: "2026-02", plant: "sakura", goal: 5, to: "2026-02-28", picked: 9, reached: 4, bloomed: 2, best: 9, sunnyWeeks: 1 });
    // The run goes on over the 休息卡 day (the 9th) without counting it: 1st–8th and the 10th.
    expect(g!.days).toHaveLength(28);
    expect(g!.days[8]).toEqual({ count: 0, rest: true });
    const token = await withUser(u, (tx) => shareCard(tx, u, "garden", "2026-02", g!));
    expect(await publicCard(token)).toMatchObject({ kind: "garden", data: { picked: 9 } });
  });

  it("stops at today in the current month and refuses a month to come", async () => {
    const u = await createUser();
    const today: string = await withUser(u, async (tx) => localDateKey(tx.now, "Asia/Shanghai"));
    await withAdmin((tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${today}, 3)`, u);
    const g = await withUser(u, (tx) => gardenCard(tx, u, today.slice(0, 7)));
    expect(g).toMatchObject({ to: today, picked: 1 });
    const next = shiftDay(`${today.slice(0, 7)}-28`, 7).slice(0, 7);
    expect(await withUser(u, (tx) => gardenCard(tx, u, next))).toBeNull();
  });
});

describe("first-run guides", () => {
  it("remembers each guide once, keeps accounts from before the guides out, and starts over on request", async () => {
    const u = await createUser();
    const seen = async () => parseSeen((await withUser(u, (tx) => tx<{ toursSeen: string }[]>`SELECT tours_seen FROM profiles WHERE ${tx.owner()}`))[0].toursSeen);
    expect(await seen()).toEqual([]);
    await withUser(u, (tx) => markTourSeen(tx, u, "today"));
    await withUser(u, (tx) => markTourSeen(tx, u, "shop"));
    await withUser(u, (tx) => markTourSeen(tx, u, "today"));
    expect(await seen()).toEqual(["today", "shop"]);
    await withUser(u, (tx) => resetTours(tx, u));
    expect(await seen()).toEqual([]);
    await withAdmin((tx) => tx`UPDATE profiles SET tours_seen = '*' WHERE owner_id = ${u}`, u);
    await withUser(u, (tx) => markTourSeen(tx, u, "dock"));
    expect(await seen()).toEqual(["*"]);
  });
});

describe("reminder copy", () => {
  it("says what one study keeps, and what a rest card would cover", () => {
    expect(streakAtStake({ streak: 0, streakIncludesToday: false, restCards: 1 })).toBeNull();
    expect(streakAtStake({ streak: 6, streakIncludesToday: true, restCards: 1 })).toBeNull();
    expect(streakAtStake({ streak: 6, streakIncludesToday: false, restCards: 2 })).toEqual({ title: "学 1 次就能保住 6 天连续", hint: "今天不学的话会用掉 1 张休息卡（还剩 2 张）。" });
    expect(streakAtStake({ streak: 6, streakIncludesToday: false, restCards: 0 })!.hint).toContain("没有休息卡");
  });
});
