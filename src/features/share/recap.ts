import "server-only";
import type { Tx } from "@/lib/db";
import { localDateKey, localMidnight, zonedTime } from "@/lib/time";
import { bestStreak, shiftDay } from "@/features/engagement/streak";
import { sharerName } from "./service";
import type { RecapCard } from "./types";

/**
 * 学习回顾: a month ("2026-10") or a year ("2026") of study in local time, told as a short story
 * (/recap/<period>) and shareable as a card. A running period covers it so far.
 */

const PERIOD = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/;

export type Period = { period: "month" | "year"; key: string; from: string; end: string };

/** The period a key names, or null when it is malformed or has not begun by `today`. */
export function parsePeriod(key: string, today: string): Period | null {
  const m = PERIOD.exec(key);
  if (!m || Number(m[1]) < 2000) return null;
  const year = Number(m[1]);
  let period: Period;
  if (m[2]) {
    const month = Number(m[2]);
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    period = { period: "month", key, from: `${key}-01`, end: shiftDay(next, -1) };
  } else {
    period = { period: "year", key, from: `${year}-01-01`, end: `${year}-12-31` };
  }
  return period.from <= today ? period : null;
}

/** The month a recap is first offered for: the last complete month. */
export function lastMonth(today: string) {
  return shiftDay(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
}

/** Months and years with any study, newest first (for choosing another recap). */
export async function recapPeriods(tx: Tx) {
  const rows = await tx<{ month: string; total: number }[]>`
    SELECT substr(day, 1, 7) AS month, sum(count) AS total FROM activity_days
    WHERE ${tx.owner()} AND count > 0 GROUP BY substr(day, 1, 7) ORDER BY month DESC`;
  const months = rows.map((r) => r.month);
  return { months, years: [...new Set(months.map((m) => m.slice(0, 4)))] };
}

const num = (v: unknown) => Number(v ?? 0);

/** The recap of a period (see parsePeriod), or null when nothing was learned in it. */
export async function buildRecap(tx: Tx, ownerId: string, p: Period): Promise<RecapCard | null> {
  const { name, tz, theme } = await sharerName(tx, ownerId);
  const today = localDateKey(tx.now, tz);
  const ongoing = p.end >= today;
  const to = ongoing ? today : p.end;

  const dayRows = await tx<{ day: string; count: number }[]>`
    SELECT day, count FROM activity_days WHERE ${tx.owner()} AND day >= ${p.from} AND day <= ${to} AND count > 0 ORDER BY day`;
  const active = dayRows.map((r) => ({ day: r.day, count: num(r.count) }));
  const total = active.reduce((sum, r) => sum + r.count, 0);
  if (!total) return null;

  let series: number[];
  if (p.period === "month") {
    const length = Number(p.end.slice(8, 10));
    series = Array.from({ length }, () => 0);
    for (const r of active) series[Number(r.day.slice(8, 10)) - 1] = r.count;
  } else {
    series = Array.from({ length: 12 }, () => 0);
    for (const r of active) series[Number(r.day.slice(5, 7)) - 1] += r.count;
  }
  const busiest = active.reduce<{ day: string; count: number } | null>((best, r) => (!best || r.count > best.count ? r : best), null);

  // Ratings, questions added and exams within the local days of the period.
  const lo = localMidnight(p.from, tz);
  const hi = localMidnight(shiftDay(to, 1), tz);
  const [[ratings], topics, [added], [exams], times] = await Promise.all([
    tx<{ questions: number; familiar: number }[]>`
      SELECT count(DISTINCT question_id) AS questions, COALESCE(sum(CASE WHEN rating = 'good' THEN 1 ELSE 0 END), 0) AS familiar
      FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${lo} AND reviewed_at < ${hi}`,
    tx<{ name: string; count: number }[]>`
      SELECT t.name, count(*) AS count FROM review_logs l
      JOIN questions q ON q.id = l.question_id JOIN topics t ON t.id = q.topic_id
      WHERE ${tx.owner("l")} AND l.reviewed_at >= ${lo} AND l.reviewed_at < ${hi}
      GROUP BY t.name ORDER BY count DESC, t.name LIMIT 5`,
    tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND created_at >= ${lo} AND created_at < ${hi}`,
    tx<{ n: number }[]>`
      SELECT count(*) AS n FROM exams WHERE ${tx.owner()} AND status = 'submitted' AND submitted_at >= ${lo} AND submitted_at < ${hi}`,
    // Only the times, to find the hour of the day studied most (local time, so counted here).
    tx<{ at: Date }[]>`SELECT reviewed_at AS at FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${lo} AND reviewed_at < ${hi}`,
  ]);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const { at } of times) hours[zonedTime(new Date(at), tz).hour]++;
  const peak = Math.max(...hours);

  return {
    kind: "recap",
    theme,
    name,
    period: p.period,
    key: p.key,
    from: p.from,
    to,
    ongoing,
    series,
    total,
    activeDays: active.length,
    days: Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${p.from}T00:00:00Z`)) / 86400_000) + 1,
    questions: num(ratings?.questions),
    familiar: num(ratings?.familiar),
    added: num(added?.n),
    exams: num(exams?.n),
    bestStreak: bestStreak(active.map((r) => r.day), new Set()),
    busiest,
    peakHour: peak ? hours.indexOf(peak) : null,
    topics: topics.map((t) => ({ name: t.name, count: num(t.count) })),
  };
}

/** Days into a month during which last month's recap is offered on the today page. */
export const RECAP_OFFER_DAYS = 7;

/**
 * The recaps the today page offers: in a month's first week, last month's (and in January, last
 * year's), when anything was learned then.
 */
export async function recapOffer(tx: Tx, today: string): Promise<{ month: string; year: string | null } | null> {
  if (Number(today.slice(8, 10)) > RECAP_OFFER_DAYS) return null;
  const month = lastMonth(today);
  const year = today.slice(5, 7) === "01" ? month.slice(0, 4) : null;
  const [row] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM activity_days WHERE ${tx.owner()} AND count > 0 AND day >= ${`${month}-01`} AND day < ${`${today.slice(0, 7)}-01`}`;
  return num(row?.n) > 0 ? { month, year } : null;
}
