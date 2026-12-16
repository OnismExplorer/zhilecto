import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { bumpActivity } from "@/features/engagement/service";
import { weekStart, shiftDay } from "@/features/engagement/streak";
import { localDateKey } from "@/lib/time";
import { publicCard, revokeCard, shareCard, weeklyReview } from "@/features/share/service";
import { buildRecap, lastMonth, parsePeriod, recapOffer, recapPeriods } from "@/features/share/recap";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const DAY = 86400_000;

describe("share cards", () => {
  it("summarises last week (Monday to Sunday) and is empty without activity", async () => {
    const u = await createUser();
    expect(await withUser(u, (tx) => weeklyReview(tx, u))).toBeNull();
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "网络" }));
    await withUser(u, async (tx) => {
      // Noon (UTC+8) on last Tuesday and Thursday.
      const monday = shiftDay(weekStart(localDateKey(tx.now, "Asia/Shanghai")), -7);
      for (const [offset, rating] of [[1, "good"], [3, "hard"], [3, "good"]] as const) {
        const at = new Date(`${shiftDay(monday, offset)}T04:00:00Z`);
        await tx`INSERT INTO review_logs (owner_id, question_id, rating, reviewed_at, next_due_at, interval_seconds, familiar_streak, was_new, algorithm_version, request_id)
          VALUES (${u}, ${q.id}, ${rating}, ${at}, ${new Date(at.getTime() + DAY)}, 86400, 1, false, 'v1', ${randomUUID()})`;
        await bumpActivity(tx, u, 1, at);
      }
    });
    const week = await withUser(u, (tx) => weeklyReview(tx, u));
    expect(week).toMatchObject({ kind: "weekly", total: 3, activeDays: 2, familiar: 2, questions: 1, days: [0, 1, 0, 2, 0, 0, 0], topics: [{ name: "网络", count: 3 }] });
    expect(week!.to).toBe(shiftDay(week!.from, 6));
  });

  it("shares one link per thing, readable by anyone until stopped, and only by its owner otherwise", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const data = { kind: "weekly" as const, name: "小林", from: "2026-11-09", to: "2026-11-15", days: [1, 0, 0, 0, 0, 0, 0], total: 1, activeDays: 1, familiar: 1, questions: 1, streak: 1, topics: [] };
    const token = await withUser(u, (tx) => shareCard(tx, u, "weekly", data.from, data));
    expect(token).toMatch(/^[\w-]{16,64}$/);
    // Shared again: the same link, refreshed.
    expect(await withUser(u, (tx) => shareCard(tx, u, "weekly", data.from, { ...data, total: 2 }))).toBe(token);
    expect(await publicCard(token)).toMatchObject({ kind: "weekly", data: { name: "小林", total: 2 } });
    expect(await publicCard("x".repeat(16))).toBeNull();

    // Someone else can neither see it through their account (row level security on PostgreSQL;
    // SQLite filters by owner in the service) nor stop it.
    if ((await withAdmin(async (tx) => tx.dialect)) === "postgres") expect(await withUser(other, (tx) => tx`SELECT token FROM share_cards`)).toHaveLength(0);
    await withUser(other, (tx) => revokeCard(tx, token));
    expect(await publicCard(token)).not.toBeNull();

    await withUser(u, (tx) => revokeCard(tx, token));
    expect(await publicCard(token)).toBeNull();
    // Sharing it again brings the same link back.
    expect(await withUser(u, (tx) => shareCard(tx, u, "weekly", data.from, data))).toBe(token);
    expect(await publicCard(token)).not.toBeNull();
  });

  it("names periods by their local days and refuses ones that have not begun", () => {
    expect(parsePeriod("2024-02", "2026-11-25")).toEqual({ period: "month", key: "2024-02", from: "2024-02-01", end: "2024-02-29" });
    expect(parsePeriod("2025-12", "2026-11-25")?.end).toBe("2025-12-31");
    expect(parsePeriod("2026", "2026-11-25")).toMatchObject({ period: "year", from: "2026-01-01", end: "2026-12-31" });
    expect(parsePeriod("2026-12", "2026-11-25")).toBeNull();
    for (const bad of ["2026-13", "2026-1", "26", "1999", "2026-10-01"]) expect(parsePeriod(bad, "2026-11-25")).toBeNull();
    expect(lastMonth("2026-01-03")).toBe("2025-12");
  });

  it("recaps a month: its days, rhythm, topics and habits, within its local days only", async () => {
    const u = await createUser();
    const [net, algo] = await withUser(u, async (tx) => [
      await createQuestion(tx, u, { ...QUESTION, topic: "网络" }),
      await createQuestion(tx, u, { ...QUESTION, topic: "算法" }),
    ]);
    const today = await withUser(u, async (tx) => localDateKey(tx.now, "Asia/Shanghai"));
    const month = lastMonth(today);
    // Local (UTC+8) times: two evenings at 21:xx, one morning; the last one is already next month locally.
    const local = (day: string, time: string) => new Date(new Date(`${day}T${time}:00+08:00`).getTime());
    const next = `${today.slice(0, 7)}-01`;
    const logs: [Date, string, string][] = [
      [local(`${month}-03`, "21:05"), net.id, "good"],
      [local(`${month}-03`, "21:40"), net.id, "hard"],
      [local(`${month}-04`, "09:15"), algo.id, "good"],
      [local(`${month}-10`, "21:30"), net.id, "again"],
      [local(next, "00:30"), net.id, "good"],
    ];
    await withUser(u, async (tx) => {
      for (const [at, question, rating] of logs) {
        await tx`INSERT INTO review_logs (owner_id, question_id, rating, reviewed_at, next_due_at, interval_seconds, familiar_streak, was_new, algorithm_version, request_id)
          VALUES (${u}, ${question}, ${rating}, ${at}, ${new Date(at.getTime() + DAY)}, 86400, 1, false, 'v1', ${randomUUID()})`;
        await bumpActivity(tx, u, 1, at);
      }
    });

    const recap = await withUser(u, (tx) => buildRecap(tx, u, parsePeriod(month, today)!));
    expect(recap).toMatchObject({
      kind: "recap", period: "month", key: month, ongoing: false,
      total: 4, activeDays: 3, questions: 2, familiar: 2, bestStreak: 2, peakHour: 21,
      busiest: { day: `${month}-03`, count: 2 },
      topics: [{ name: "网络", count: 3 }, { name: "算法", count: 1 }],
    });
    expect(recap!.series.slice(0, 10)).toEqual([0, 0, 2, 1, 0, 0, 0, 0, 0, 1]);
    expect(recap!.days).toBe(recap!.series.length);

    // This month so far holds only the after-midnight review; a month with nothing has no recap.
    expect(await withUser(u, (tx) => buildRecap(tx, u, parsePeriod(today.slice(0, 7), today)!))).toMatchObject({ ongoing: true, total: 1, to: today });
    expect(await withUser(u, (tx) => buildRecap(tx, u, parsePeriod("2001-01", today)!))).toBeNull();
    expect((await withUser(u, (tx) => recapPeriods(tx))).months).toEqual([today.slice(0, 7), month]);

    // Offered on the today page in a month's first week only.
    expect(await withUser(u, (tx) => recapOffer(tx, `${today.slice(0, 7)}-02`))).toEqual({ month, year: today.slice(5, 7) === "01" ? month.slice(0, 4) : null });
    expect(await withUser(u, (tx) => recapOffer(tx, `${today.slice(0, 7)}-08`))).toBeNull();

    // Shared like any card (the share_cards kind now allows it).
    const token = await withUser(u, (tx) => shareCard(tx, u, "recap", recap!.key, recap!));
    expect(await publicCard(token)).toMatchObject({ kind: "recap", data: { key: month, total: 4 } });
  });
});

