import "server-only";
import type { Tx } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { bestStreak, currentStreak, settleRestDays, shiftDay } from "./streak";

/**
 * Learning activity per local day (ratings of questions and knowledge cards, exam answers):
 * the base of the daily goal, streaks and the activity heatmap. Counted when it happens, in the
 * user's time zone; accounts that predate this table are rebuilt once from their logs.
 */

async function timezoneOf(tx: Tx, ownerId: string) {
  const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE owner_id = ${ownerId}`;
  return p?.timezone ?? "Asia/Shanghai";
}

export async function bumpActivity(tx: Tx, ownerId: string, n = 1, at: Date = tx.now) {
  if (n === 0) return;
  const day = localDateKey(at, await timezoneOf(tx, ownerId));
  await tx`
    INSERT INTO activity_days (owner_id, day, count) VALUES (${ownerId}, ${day}, ${Math.max(0, n)})
    ON CONFLICT (owner_id, day) DO UPDATE SET count = CASE WHEN activity_days.count + ${n} < 0 THEN 0 ELSE activity_days.count + ${n} END`;
}

/** Recomputes the table from the logs (first use, and after restoring a backup). */
export async function rebuildActivity(tx: Tx, ownerId: string) {
  const tz = await timezoneOf(tx, ownerId);
  const rows = await tx<{ at: Date }[]>`
    SELECT reviewed_at AS at FROM review_logs WHERE ${tx.owner()}
    UNION ALL SELECT reviewed_at AS at FROM knowledge_review_logs WHERE ${tx.owner()}
    UNION ALL SELECT i.answered_at AS at FROM exam_items i JOIN exams e ON e.id = i.exam_id
      WHERE ${tx.owner("i")} AND e.status = 'submitted' AND i.response IS NOT NULL AND i.answered_at IS NOT NULL`;
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = localDateKey(r.at, tz);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  await tx`DELETE FROM activity_days WHERE ${tx.owner()}`;
  const values = [...counts].map(([day, count]) => ({ ownerId, day, count }));
  for (let i = 0; i < values.length; i += 500) await tx`INSERT INTO activity_days ${tx.values(values.slice(i, i + 500))}`;
  return values.length;
}

export type Engagement = {
  goal: number;
  today: number;
  /** Consecutive days with activity, ending today (or yesterday while today is still open); rest days bridge it. */
  streak: number;
  streakIncludesToday: boolean;
  best: number;
  activeDays: number;
  /** 休息卡 in hand. */
  restCards: number;
  /** Last `days` local days, oldest first; `rest`: covered by a card. */
  days: { day: string; count: number; rest?: boolean }[];
};

export async function getEngagement(tx: Tx, ownerId: string, days = 182): Promise<Engagement> {
  const [p] = await tx<{ timezone: string; dailyGoal: number; restCards: number; restGrantedWeek: string | null }[]>`
    SELECT timezone, daily_goal, rest_cards, rest_granted_week FROM profiles WHERE owner_id = ${ownerId}`;
  const tz = p?.timezone ?? "Asia/Shanghai";
  let rows = await tx<{ day: string; count: number }[]>`SELECT day, count FROM activity_days WHERE ${tx.owner()} ORDER BY day`;
  if (!rows.length) {
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()}`;
    if (n > 0) {
      await rebuildActivity(tx, ownerId);
      rows = await tx<{ day: string; count: number }[]>`SELECT day, count FROM activity_days WHERE ${tx.owner()} ORDER BY day`;
    }
  }
  const byDay = new Map(rows.map((r) => [r.day, r.count]));
  const active = (day: string) => (byDay.get(day) ?? 0) > 0;
  const today = localDateKey(tx.now, tz);
  const todayCount = byDay.get(today) ?? 0;
  const activeDays = rows.filter((r) => r.count > 0).map((r) => r.day);

  // 休息卡: this week's grant, and missed days covered while there are cards for them.
  const rest = new Set((await tx<{ day: string }[]>`SELECT day FROM rest_days WHERE ${tx.owner()}`).map((r) => r.day));
  const settled = settleRestDays({
    today,
    active,
    rest,
    cards: p?.restCards ?? 0,
    grantedWeek: p?.restGrantedWeek ?? null,
    lastActive: activeDays.filter((d) => d < today).at(-1) ?? null,
  });
  if (p && (settled.cards !== p.restCards || settled.grantedWeek !== p.restGrantedWeek)) {
    await tx`UPDATE profiles SET rest_cards = ${settled.cards}, rest_granted_week = ${settled.grantedWeek} WHERE owner_id = ${ownerId}`;
  }
  for (const day of settled.newRest) {
    await tx`INSERT INTO rest_days (owner_id, day) VALUES (${ownerId}, ${day}) ON CONFLICT (owner_id, day) DO NOTHING`;
    rest.add(day);
  }

  const streak = currentStreak(active, rest, today);
  return {
    goal: p?.dailyGoal ?? 10,
    today: todayCount,
    streak,
    streakIncludesToday: todayCount > 0,
    best: Math.max(bestStreak(activeDays, rest), streak),
    activeDays: activeDays.length,
    restCards: settled.cards,
    days: Array.from({ length: days }, (_, i) => {
      const day = shiftDay(today, i - days + 1);
      return { day, count: byDay.get(day) ?? 0, ...(rest.has(day) ? { rest: true } : {}) };
    }),
  };
}

export type CheckinDay = { day: string; count: number; rest?: boolean };
export type CheckinMonth = {
  /** "2026-12". */
  month: string;
  days: CheckinDay[];
  /** The account's first month with study ("YYYY-MM"), how far back the calendar goes; null without any. */
  firstMonth: string | null;
};

/** One month of the 拾光日历: study per local day and the days a 休息卡 covered. */
export async function checkinMonth(tx: Tx, month: string): Promise<CheckinMonth> {
  const [y, m] = month.split("-").map(Number);
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(length).padStart(2, "0")}`;
  const [rows, rest, [first]] = await Promise.all([
    tx<{ day: string; count: number }[]>`SELECT day, count FROM activity_days WHERE ${tx.owner()} AND day >= ${from} AND day <= ${to}`,
    tx<{ day: string }[]>`SELECT day FROM rest_days WHERE ${tx.owner()} AND day >= ${from} AND day <= ${to}`,
    tx<{ day: string | null }[]>`SELECT min(day) AS day FROM activity_days WHERE ${tx.owner()} AND count > 0`,
  ]);
  const counts = new Map(rows.map((r) => [r.day, Number(r.count)]));
  const rested = new Set(rest.map((r) => r.day));
  return {
    month,
    firstMonth: first?.day ? first.day.slice(0, 7) : null,
    days: Array.from({ length }, (_, i) => {
      const day = `${month}-${String(i + 1).padStart(2, "0")}`;
      return { day, count: counts.get(day) ?? 0, ...(rested.has(day) ? { rest: true } : {}) };
    }),
  };
}
