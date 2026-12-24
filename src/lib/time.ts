/** Time helpers. All timestamps are stored in UTC; display uses the user's IANA time zone. */

export const DEFAULT_TIMEZONE = "Asia/Shanghai";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** Offset of `tz` from UTC at instant `date`, in milliseconds (east of UTC is positive). */
export function timeZoneOffsetMs(date: Date, tz: string): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The UTC instant at which the local calendar day containing `now` begins in `tz`. */
export function startOfLocalDay(now: Date, tz: string): Date {
  const p = zonedParts(now, tz);
  const midnightAsUtc = Date.UTC(p.year, p.month - 1, p.day);
  let guess = midnightAsUtc - timeZoneOffsetMs(new Date(midnightAsUtc), tz);
  // Re-evaluate the offset at the guessed instant to handle DST transitions.
  guess = midnightAsUtc - timeZoneOffsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** The UTC instant at which the clocks in `tz` show `time` ("20:30") on calendar day `key` ("2026-10-25"). */
export function localTime(key: string, time: string, tz: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const asUtc = Date.UTC(y, m - 1, d, hour, minute);
  let guess = asUtc - timeZoneOffsetMs(new Date(asUtc), tz);
  guess = asUtc - timeZoneOffsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** The UTC instant at which local calendar day `key` ("2026-10-25") begins in `tz`. */
export const localMidnight = (key: string, tz: string): Date => localTime(key, "00:00", tz);

/** The UTC instant at which the local calendar day after the one containing `now` begins in `tz`. */
export function startOfNextLocalDay(now: Date, tz: string): Date {
  const [y, m, d] = localDateKey(now, tz).split("-").map(Number);
  return localMidnight(new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10), tz);
}

/** Local calendar date key, e.g. "2026-10-25". */
export function localDateKey(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function formatDateTime(date: Date | string, tz: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(date));
}

export function formatDate(date: Date | string, tz: string): string {
  const d = new Date(date);
  const day = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, month: "long", day: "numeric" }).format(d);
  const weekday = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, weekday: "long" }).format(d);
  return `${day} · ${weekday}`;
}

/** Human description of a due time relative to now, in the user's calendar. */
export function describeDue(due: Date | string | null, now: Date, tz: string): string {
  if (!due) return "新题";
  const d = new Date(due);
  if (d.getTime() <= now.getTime()) return "已到期";
  const dayMs = 86400_000;
  const days = Math.round((startOfLocalDay(d, tz).getTime() - startOfLocalDay(now, tz).getTime()) / dayMs);
  const time = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `明天 ${time}`;
  if (days < 30) return `${days} 天后`;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: tz, month: "numeric", day: "numeric" }).format(d);
}

export function greeting(now: Date, tz: string): string {
  const h = zonedParts(now, tz).hour;
  if (h < 5) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

/** Local wall-clock hour and minute in `tz`. */
export function zonedTime(date: Date, tz: string): { hour: number; minute: number } {
  const p = zonedParts(date, tz);
  return { hour: p.hour, minute: p.minute };
}
