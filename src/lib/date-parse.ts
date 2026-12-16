/**
 * Calendar days as "YYYY-MM-DD" keys (local, no time zone), and a reader for dates typed the way
 * people say them: 明天、下周三、3 天后、月底、下个月 5 号、12.25、2026-12-25, with an optional
 * time (明天 9 点、下周一下午 3 点半、今晚 8:30).
 */

export type DayKey = string;
export type Clock = { h: number; m: number };
export type Parsed = { date: Date; time?: Clock };
/** For a date given without its year or week: the next one ("future"), the last one ("past") or this one. */
export type Prefer = "future" | "past" | "nearest";

const pad = (n: number) => String(n).padStart(2, "0");
export const toKey = (d: Date): DayKey => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function fromKey(s: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}
export const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Same day of another month, clamped to its last day (1 月 31 日 + 1 月 → 2 月 28/29 日). */
export function addMonths(d: Date, n: number) {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
}
export const daysBetween = (a: Date, b: Date) => Math.round((dayOf(b).getTime() - dayOf(a).getTime()) / 86_400_000);

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
export const weekdayName = (d: Date) => `周${WEEKDAYS[d.getDay()]}`;
/** 2026 年 12 月 25 日 */
export const formatDay = (d: Date) => `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
export const formatClock = (t: Clock) => `${pad(t.h)}:${pad(t.m)}`;

/** 今天 / 明天 / 后天 / 3 天后 / 昨天 / 5 天前 (and weeks, months beyond that). */
export function relativeDay(d: Date, today: Date) {
  const n = daysBetween(today, d);
  const named: Record<number, string> = { 0: "今天", 1: "明天", 2: "后天", [-1]: "昨天", [-2]: "前天" };
  if (n in named) return named[n];
  const abs = Math.abs(n);
  const span = abs < 14 ? `${abs} 天` : abs < 60 ? `${Math.round(abs / 7)} 周` : abs < 730 ? `${Math.round(abs / 30.44)} 个月` : `${Math.round(abs / 365.25)} 年`;
  return n > 0 ? `${span}后` : `${span}前`;
}

const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const NUM = "(\\d{1,4}|[零〇一二两三四五六七八九十]{1,3})";
const HOUR = "(\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})";
/** 12, 十二, 二十三, 两 → numbers (up to 99 in Chinese numerals). */
export function readNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  if (!/^[零〇一二两三四五六七八九十]+$/.test(s)) return null;
  if (!s.includes("十")) return s.length === 1 ? DIGIT[s] : null;
  const [tens, ones] = s.split("十");
  if (s.split("十").length > 2) return null;
  const t = tens === "" ? 1 : DIGIT[tens];
  const o = ones === "" ? 0 : DIGIT[ones];
  return t === undefined || o === undefined || tens.length > 1 || ones.length > 1 ? null : t * 10 + o;
}

const WEEKDAY_OF: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7 };

function valid(y: number, m: number, d: number) {
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/** Monday of the week containing `d` (weeks start on Monday). */
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

function readDate(s: string, today: Date, prefer: Prefer): Date | null {
  let m: RegExpExecArray | null;
  const named: Record<string, number> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3, 昨天: -1, 昨日: -1, 前天: -2, 大前天: -3 };
  if (s in named) return addDays(today, named[s]);

  // 3 天后、两周后、1 个月后、一年以后 (and 前)
  if ((m = new RegExp(`^${NUM}个?(天|日|周|星期|礼拜|月|年)(后|以后|之后|前|以前|之前)$`).exec(s))) {
    const n = readNumber(m[1]);
    if (n === null) return null;
    const sign = m[3].endsWith("后") ? 1 : -1;
    const unit = m[2];
    if (unit === "天" || unit === "日") return addDays(today, sign * n);
    if (unit === "月") return addMonths(today, sign * n);
    if (unit === "年") return addMonths(today, sign * n * 12);
    return addDays(today, sign * n * 7);
  }
  if ((m = /^(半个月|半年)(后|以后|之后)$/.exec(s))) return m[1] === "半年" ? addMonths(today, 6) : addDays(today, 15);

  // 下周三、本周五、周日、上星期一、下下周二
  if ((m = /^(下下|下个?|上个?|本|这个?)?(周|星期|礼拜)([一二三四五六日天1-7])$/.exec(s))) {
    const wd = WEEKDAY_OF[m[3]];
    const shift = { 下下: 2, 下: 1, 下个: 1, 上: -1, 上个: -1, 本: 0, 这: 0, 这个: 0 }[m[1] ?? ""] ?? null;
    const day = addDays(mondayOf(today), (shift ?? 0) * 7 + wd - 1);
    if (shift === null && prefer === "future" && day < today) return addDays(day, 7);
    if (shift === null && prefer === "past" && day > today) return addDays(day, -7);
    return day;
  }

  // 月初、月底、下月底、上个月末、年底、年初
  const monthOf: Record<string, number> = { "": 0, 本: 0, 这个: 0, 这: 0, 本个: 0, 下: 1, 下个: 1, 上: -1, 上个: -1 };
  if ((m = /^(下个?|上个?|本|这个?)?月(初|底|末)$/.exec(s))) {
    const base = addMonths(new Date(today.getFullYear(), today.getMonth(), 1), monthOf[m[1] ?? ""] ?? 0);
    return m[2] === "初" ? base : new Date(base.getFullYear(), base.getMonth() + 1, 0);
  }
  if ((m = /^(今年|明年|去年)?(年初|年底|年末)$/.exec(s))) {
    const y = today.getFullYear() + ({ 明年: 1, 去年: -1 }[m[1] ?? ""] ?? 0);
    return m[2] === "年初" ? new Date(y, 0, 1) : new Date(y, 11, 31);
  }
  // 下个月、下月 5 号、本月 20 日
  if ((m = new RegExp(`^(下个?月|上个?月|本月|这个月)(?:${NUM}[号日]?)?$`).exec(s))) {
    const shift = m[1].startsWith("下") ? 1 : m[1].startsWith("上") ? -1 : 0;
    if (!m[2]) return addMonths(today, shift);
    const d = readNumber(m[2]);
    const first = addMonths(new Date(today.getFullYear(), today.getMonth(), 1), shift);
    return d === null ? null : valid(first.getFullYear(), first.getMonth() + 1, d);
  }
  if (s === "明年" || s === "去年") return addMonths(today, s === "明年" ? 12 : -12);

  // Full dates: 2026-12-25、2026/12/25、2026.12.25、2026年12月25日、20261225、明年 3 月 1 日
  if ((m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?$/.exec(s)) || (m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) {
    return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  if ((m = new RegExp(`^(今年|明年|去年)${NUM}月${NUM}[日号]?$`).exec(s))) {
    const y = today.getFullYear() + ({ 明年: 1, 去年: -1 }[m[1]] ?? 0);
    const mo = readNumber(m[2]);
    const d = readNumber(m[3]);
    return mo === null || d === null ? null : valid(y, mo, d);
  }
  // Without the year: 12-25、12/25、12.25、12月25日、十二月二十五
  if ((m = /^(\d{1,2})[-/.](\d{1,2})$/.exec(s)) || (m = new RegExp(`^${NUM}月${NUM}[日号]?$`).exec(s))) {
    const mo = readNumber(m[1]);
    const d = readNumber(m[2]);
    if (mo === null || d === null) return null;
    const date = valid(today.getFullYear(), mo, d);
    if (!date) return null;
    if (prefer === "future" && date < today) return valid(today.getFullYear() + 1, mo, d);
    if (prefer === "past" && date > today) return valid(today.getFullYear() - 1, mo, d);
    return date;
  }
  // Only the day: 25 号、25 日
  if ((m = new RegExp(`^${NUM}[号日]$`).exec(s))) {
    const d = readNumber(m[1]);
    if (d === null) return null;
    const date = valid(today.getFullYear(), today.getMonth() + 1, d);
    if (date && prefer === "future" && date < today) {
      const next = addMonths(new Date(today.getFullYear(), today.getMonth(), 1), 1);
      return valid(next.getFullYear(), next.getMonth() + 1, d);
    }
    return date;
  }
  return null;
}

const PART_OF_DAY: Record<string, number> = { 凌晨: 0, 早上: 0, 早: 0, 上午: 0, 中午: 12, 下午: 12, 傍晚: 12, 晚上: 12, 今晚: 12, 晚: 12, 夜里: 12 };

function readClock(part: string | undefined, hs: string, ms: string | undefined, half: boolean): Clock | null {
  let h = readNumber(hs);
  const m = half ? 30 : ms ? readNumber(ms) : 0;
  if (h === null || m === null || m > 59) return null;
  const offset = part ? PART_OF_DAY[part] : 0;
  if (offset === 12 && h < 12) h += 12;
  if (part === "中午" && h === 24) h = 12;
  if (h > 23) return null;
  return { h, m };
}

/**
 * Reads what was typed into a date (and, with `withTime`, time) field. Returns null when it is
 * not a date this understands. `today` is the local day the words are relative to.
 */
export function parseNatural(text: string, now: Date, { prefer = "nearest", withTime = false }: { prefer?: Prefer; withTime?: boolean } = {}): Parsed | null {
  const s = text.trim().replace(/\s+/g, "").replace(/：/g, ":");
  if (!s) return null;
  const today = dayOf(now);
  const direct = readDate(s, today, prefer);
  if (direct) return { date: direct };
  if (!withTime) return null;

  // A time at the end: 9点、9点半、9点15分、09:30、下午3点、今晚8点 (alone it means today)
  const m = new RegExp(`^(.*?)(凌晨|早上|早|上午|中午|下午|傍晚|晚上|今晚|晚|夜里)?${HOUR}(?::(\\d{1,2})|[点时](半|${HOUR}分?)?)$`).exec(s);
  if (!m) return null;
  const [, head, part, hs, colonMin, after] = m;
  const half = after === "半";
  const mins = colonMin ?? (after && !half ? after.replace(/分$/, "") : undefined);
  const time = readClock(part, hs, mins, half);
  if (!time) return null;
  const datePart = part === "今晚" ? (head ? null : today) : head ? readDate(head, today, prefer) : today;
  return datePart ? { date: datePart, time } : null;
}
