import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { calendarFile } from "@/lib/ics";
import { signLink, verifyLink } from "@/lib/secret-box";
import { localDateKey } from "@/lib/time";
import { weekEnd } from "@/features/challenges/rules";
import { challengeTracks, currentWeek } from "@/features/challenges/service";
import { upcomingRounds } from "@/features/jobs/service";
import { MODE_LABEL } from "@/features/jobs/stages";
import { withRounds } from "@/features/plans/retro";
import { reviewForecast } from "@/features/insights/service";
import { CALENDAR_DEFAULTS, FEED_DAYS, feedEvents, REFRESH_HOURS, type CalendarOptions } from "./feed";

/**
 * 日历订阅: an address a calendar app reads now and then, without signing in. It holds the account's
 * id, a random key kept in the profile, and a signature over both: it cannot be guessed, and a new
 * key (换一个地址) or none (关闭) ends the old one.
 */
type Stored = CalendarOptions & { key: string };
const PURPOSE = "calendar";

export const calendarOptions = z.object({
  reviews: z.boolean(),
  plans: z.boolean(),
  interviews: z.boolean().default(true),
  challenge: z.boolean(),
  time: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, "时间格式无效"),
  alarm: z.boolean(),
});

const tokenOf = (userId: string, key: string) => `${userId}.${key}.${signLink(PURPOSE, `${userId}.${key}`)}`;
const parts = z.tuple([z.uuid(), z.string().regex(/^[\w-]{16}$/), z.string().min(16).max(64)]);

/** The account and key in an address that this site gave out. */
export function readCalendarToken(token: string): { userId: string; key: string } | null {
  const r = parts.safeParse(token.replace(/\.ics$/, "").split("."));
  return r.success && verifyLink(PURPOSE, `${r.data[0]}.${r.data[1]}`, r.data[2]) ? { userId: r.data[0], key: r.data[1] } : null;
}

async function stored(tx: Tx): Promise<Stored | null> {
  const [p] = await tx<{ calendar: Partial<Stored> | null }[]>`SELECT calendar FROM profiles WHERE ${tx.owner()}`;
  return p?.calendar?.key ? { ...CALENDAR_DEFAULTS, ...p.calendar, key: p.calendar.key } : null;
}
const store = (tx: Tx, value: Stored | null) => tx`UPDATE profiles SET calendar = ${value ? tx.json(value) : null}, updated_at = ${tx.now} WHERE ${tx.owner()}`;

export type CalendarSettings = { token: string | null; options: CalendarOptions };

export async function calendarSettings(tx: Tx, userId: string): Promise<CalendarSettings> {
  const s = await stored(tx);
  if (!s) return { token: null, options: CALENDAR_DEFAULTS };
  const { key, ...options } = s;
  return { token: tokenOf(userId, key), options };
}

/** Opens the feed; when it is open already, gives it a new address. */
export async function openCalendar(tx: Tx, userId: string): Promise<CalendarSettings> {
  await store(tx, { ...CALENDAR_DEFAULTS, ...(await stored(tx)), key: randomBytes(12).toString("base64url") });
  return calendarSettings(tx, userId);
}
export const closeCalendar = (tx: Tx) => store(tx, null);

export async function saveCalendarOptions(tx: Tx, input: unknown) {
  const options = calendarOptions.parse(input);
  const s = await stored(tx);
  if (s) await store(tx, { ...options, key: s.key });
}

/** The feed behind an address, or null when it is not (or no longer) valid. */
export async function calendarFeed(token: string, site: string, now = new Date()): Promise<string | null> {
  const who = readCalendarToken(token);
  if (!who) return null;
  return withUser(who.userId, async (tx) => {
    const s = await stored(tx);
    const [user] = await tx<{ timezone: string; dailyNewLimit: number }[]>`
      SELECT p.timezone, p.daily_new_limit FROM profiles p JOIN users u ON u.id = p.owner_id WHERE ${tx.owner("p")} AND u.disabled_at IS NULL`;
    if (!user || s?.key !== who.key) return null;
    const tz = user.timezone;
    const week = currentWeek(now);
    const forecast = s.reviews ? await reviewForecast(tx, tz, user.dailyNewLimit, FEED_DAYS) : { days: [], overdue: 0 };
    const plans = s.plans
      ? await tx<{ id: string; name: string; targetRole: string; targetDate: string }[]>`
          SELECT id, name, target_role, CAST(target_date AS TEXT) AS target_date FROM study_plans
          WHERE ${tx.owner()} AND status = 'active' AND target_date IS NOT NULL AND CAST(target_date AS TEXT) >= ${localDateKey(now, tz)} ${s.interviews ? tx`AND NOT ${withRounds(tx)}` : tx``} ORDER BY target_date, id`
      : [];
    // A plan that follows an application's rounds is not shown again on the day of the round.
    const rounds = s.interviews ? await upcomingRounds(tx, 180) : [];
    let challengeEnds: string | null = null;
    if (s.challenge && (await challengeTracks(tx)).length) {
      const [done] = await tx`SELECT 1 FROM challenge_entries WHERE user_id = ${who.userId} AND week = ${week} AND submitted_at IS NOT NULL`;
      if (!done) challengeEnds = weekEnd(week);
    }
    // The address is a secret; what calendar apps show of an event is not.
    const id = signLink("calendar-uid", who.userId).slice(0, 12);
    return calendarFile({ name: "知拾", events: feedEvents({ ...forecast, plans, rounds: rounds.map((r) => ({ ...r, startsAt: r.startsAt!, mode: MODE_LABEL[r.mode] })), challengeEnds }, s, { tz, site, id }), now, refreshHours: REFRESH_HOURS });
  });
}
