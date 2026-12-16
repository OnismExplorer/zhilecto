import "server-only";
import { publicName } from "@/lib/public-name";
import { randomBytes } from "node:crypto";
import { withSystem, type Tx } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { shiftDay, weekStart } from "@/features/engagement/streak";
import { checkinMonth, getEngagement } from "@/features/engagement/service";
import type { CardThemeName, ExamCard, GardenCard, PracticeCard, ShareCardData, ShareKind, WeeklyCard } from "./types";
import { openSessionView } from "@/features/practice/service";
import { getExamView } from "@/features/exams/service";
import { weightedScore } from "@/features/exams/schemas";
import { computeAccuracy } from "@/lib/metrics";

export type { ShareCardData, ShareKind, WeeklyCard };

/**
 * Share cards: a snapshot of a result the owner chose to share, readable by anyone with its link
 * (/c/<token>). Only the snapshot is ever exposed, never the account behind it.
 */

const displayName = (u: { displayName: string | null }) => publicName(u, "知拾学习者");

/**
 * The most recent complete week (the one before this week's Monday), or this week so far with
 * `current`. Null when nothing was learned in it.
 */
export async function weeklyReview(tx: Tx, ownerId: string, { current = false }: { current?: boolean } = {}): Promise<WeeklyCard | null> {
  const [p] = await tx<{ timezone: string; displayName: string | null; email: string; cardTheme: string }[]>`
    SELECT p.timezone, u.display_name, u.email, p.card_theme FROM profiles p JOIN users u ON u.id = p.owner_id WHERE p.owner_id = ${ownerId}`;
  const tz = p?.timezone ?? "Asia/Shanghai";
  const today = localDateKey(tx.now, tz);
  const from = current ? weekStart(today) : shiftDay(weekStart(today), -7);
  const to = shiftDay(from, 6);
  const keys = Array.from({ length: 7 }, (_, i) => shiftDay(from, i));
  const counts = await tx<{ day: string; count: number }[]>`
    SELECT day, count FROM activity_days WHERE ${tx.owner()} AND day >= ${from} AND day <= ${to}`;
  const byDay = new Map(counts.map((c) => [c.day, c.count]));
  const days = keys.map((k) => byDay.get(k) ?? 0);
  const total = days.reduce((a, b) => a + b, 0);
  if (!total) return null;

  // Ratings of the week, by local day (a day either side, then filtered by the local date).
  const lo = new Date(`${shiftDay(from, -1)}T00:00:00Z`);
  const hi = new Date(`${shiftDay(to, 2)}T00:00:00Z`);
  const logs = await tx<{ at: Date; rating: string; questionId: string; topicName: string | null }[]>`
    SELECT l.reviewed_at AS at, l.rating, l.question_id, t.name AS topic_name
    FROM review_logs l JOIN questions q ON q.id = l.question_id LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("l")} AND l.reviewed_at >= ${lo} AND l.reviewed_at < ${hi}`;
  const week = logs.filter((l) => {
    const k = localDateKey(l.at, tz);
    return k >= from && k <= to;
  });
  const topicCounts = new Map<string, number>();
  for (const l of week) if (l.topicName) topicCounts.set(l.topicName, (topicCounts.get(l.topicName) ?? 0) + 1);
  const e = await getEngagement(tx, ownerId, 1);
  return {
    kind: "weekly",
    theme: cardTheme(p?.cardTheme),
    name: p ? displayName(p) : "我",
    from,
    to,
    days,
    total,
    activeDays: days.filter((d) => d > 0).length,
    familiar: week.filter((l) => l.rating === "good").length,
    questions: new Set(week.map((l) => l.questionId)).size,
    streak: e.streak,
    topics: [...topicCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count })),
  };
}

const newToken = () => randomBytes(12).toString("base64url");

/**
 * The share link for a snapshot: the same card (and link) when the same thing is shared again,
 * with its snapshot refreshed; a stopped card is shared anew.
 */
export async function shareCard(tx: Tx, ownerId: string, kind: ShareKind, refId: string, data: ShareCardData) {
  const [existing] = await tx<{ token: string }[]>`
    SELECT token FROM share_cards WHERE ${tx.owner()} AND kind = ${kind} AND ref_id = ${refId}`;
  if (existing) {
    await tx`UPDATE share_cards SET data = ${tx.json(data)}, revoked_at = NULL WHERE ${tx.owner()} AND token = ${existing.token}`;
    return existing.token;
  }
  const token = newToken();
  await tx`
    INSERT INTO share_cards (token, owner_id, kind, ref_id, data, created_at)
    VALUES (${token}, ${ownerId}, ${kind}, ${refId}, ${tx.json(data)}, ${tx.now})`;
  return token;
}

/** Stops sharing: the link shows "not found" from now on. */
export async function revokeCard(tx: Tx, token: string) {
  await tx`UPDATE share_cards SET revoked_at = ${tx.now} WHERE ${tx.owner()} AND token = ${token}`;
}

/** A shared card by its link (no account needed). */
export async function publicCard(token: string) {
  return withSystem(
    async (tx) => {
      const [row] = await tx<{ kind: ShareKind; data: ShareCardData; createdAt: Date }[]>`
        SELECT kind, data, created_at FROM share_cards WHERE token = ${token} AND revoked_at IS NULL`;
      return row ?? null;
    },
    { settings: { card_token: token } },
  );
}

/** The three topics with the most questions in a result. */
function topTopics(names: (string | null)[]) {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, count]) => ({ name, count }));
}

export async function sharerName(tx: Tx, ownerId: string) {
  const [u] = await tx<{ displayName: string | null; email: string; timezone: string | null; cardTheme: string | null }[]>`
    SELECT u.display_name, u.email, p.timezone, p.card_theme FROM users u LEFT JOIN profiles p ON p.owner_id = u.id WHERE u.id = ${ownerId}`;
  return { name: u ? displayName(u) : "我", tz: u?.timezone ?? "Asia/Shanghai", theme: cardTheme(u?.cardTheme) };
}

const cardTheme = (v: string | null | undefined): CardThemeName => (v === "dusk" || v === "night" ? v : "");

/** A finished practice session as a card (computed here, from the session itself). */
export async function practiceCard(tx: Tx, ownerId: string, sessionId: string): Promise<PracticeCard | null> {
  const s = await openSessionView(tx, sessionId);
  if (!s || s.status === "active" || s.status === "paused") return null;
  const rated = s.items.filter((i) => i.status === "rated");
  if (!rated.length) return null;
  const { name, tz, theme } = await sharerName(tx, ownerId);
  const acc = computeAccuracy(rated.map((i) => ({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.rating, counted: true })));
  return {
    kind: "practice",
    theme,
    name,
    date: localDateKey(s.endedAt ?? tx.now, tz),
    total: rated.length,
    familiar: rated.filter((i) => i.rating === "good").length,
    accuracy: acc.answered ? acc.accuracy : null,
    elapsedMs: s.elapsedMs,
    topics: topTopics(rated.map((i) => i.topicName)),
  };
}

/** A submitted exam as a card. */
export async function examCard(tx: Tx, ownerId: string, examId: string): Promise<ExamCard | null> {
  const e = await getExamView(tx, ownerId, examId);
  if (!e || e.status !== "submitted") return null;
  const { name, tz, theme } = await sharerName(tx, ownerId);
  const w = weightedScore(e.config, e.items);
  return {
    kind: "exam",
    theme,
    name,
    date: localDateKey(e.submittedAt ?? tx.now, tz),
    title: e.title.slice(0, 60),
    score: w.ratio === null || w.pending ? null : Math.round(w.ratio * 100),
    total: e.items.length,
    correct: e.items.filter((i) => i.isCorrect === true || (i.isCorrect === null && i.selfRating === "good")).length,
    elapsedMs: e.elapsedMs,
    topics: topTopics(e.items.map((i) => i.topicName)),
  };
}

/**
 * A month of the 拾光日历 as a card: each day's study (and 休息卡), and the month in figures —
 * counted as the calendar counts them (a run is bridged by a card; a sunny week is Monday to
 * Sunday all studied, within the month).
 */
export async function gardenCard(tx: Tx, ownerId: string, month: string): Promise<GardenCard | null> {
  const { name, tz, theme } = await sharerName(tx, ownerId);
  const [p] = await tx<{ dailyGoal: number; plantKind: string }[]>`SELECT daily_goal, plant_kind FROM profiles WHERE owner_id = ${ownerId}`;
  const today = localDateKey(tx.now, tz);
  if (month > today.slice(0, 7)) return null;
  const m = await checkinMonth(tx, month);
  const goal = Math.max(1, Number(p?.dailyGoal ?? 10));
  const to = m.days.at(-1)!.day < today ? m.days.at(-1)!.day : today;
  const past = m.days.filter((d) => d.day <= to);
  const picked = past.filter((d) => d.count > 0).length;
  if (!picked) return null;
  let best = 0;
  let run = 0;
  for (const d of past) {
    if (d.count > 0) best = Math.max(best, ++run);
    else if (!d.rest && d.day !== today) run = 0;
  }
  // Sunny weeks: Monday to Sunday inside the month, every day studied.
  let sunnyWeeks = 0;
  m.days.forEach((d, i) => {
    const dow = new Date(`${d.day}T00:00:00Z`).getUTCDay();
    if (dow !== 1 || i + 6 >= m.days.length) return;
    if (m.days.slice(i, i + 7).every((x) => x.day <= to && x.count > 0)) sunnyWeeks++;
  });
  return {
    kind: "garden",
    theme,
    name,
    month,
    plant: p?.plantKind ?? "",
    goal,
    days: m.days.map((d) => ({ count: d.count, ...(d.rest ? { rest: true } : {}) })),
    to,
    picked,
    reached: past.filter((d) => d.count >= goal).length,
    bloomed: past.filter((d) => d.count >= goal * 2).length,
    best,
    sunnyWeeks,
  };
}
