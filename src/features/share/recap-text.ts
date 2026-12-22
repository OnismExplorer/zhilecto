import type { RecapCard } from "./types";

/** "10 月" or "2026 年" (the year shown with a month only when it is not this one). */
export function periodName(d: Pick<RecapCard, "period" | "key">, thisYear?: string) {
  if (d.period === "year") return `${d.key} 年`;
  const [y, m] = d.key.split("-");
  return thisYear && y === thisYear ? `${Number(m)} 月` : `${y} 年 ${Number(m)} 月`;
}

/** The part of the day an hour falls in, as people say it. */
export function partOfDay(hour: number) {
  if (hour < 5) return "深夜";
  if (hour < 9) return "清晨";
  if (hour < 12) return "上午";
  if (hour < 14) return "午间";
  if (hour < 18) return "下午";
  if (hour < 20) return "傍晚";
  return "夜里";
}

/** "10.25" from "2026-10-25". */
export const shortDay = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;

/** The month `n` months from a "YYYY-MM" key. */
export function shiftMonth(key: string, n: number) {
  const [y, m] = key.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * The month /recap opens on: the last complete month; without study in it, the running month, else
 * the latest month that has any, so it never opens on an empty page while there is a story to tell.
 * `months` are the months with any study.
 */
export function defaultRecapMonth(today: string, months: readonly string[]) {
  const thisMonth = today.slice(0, 7);
  const prev = shiftMonth(thisMonth, -1);
  if (months.includes(prev)) return prev;
  return months.filter((m) => m <= thisMonth).sort().at(-1) ?? prev;
}
