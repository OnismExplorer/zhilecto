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
