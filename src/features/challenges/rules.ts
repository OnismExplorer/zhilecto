import { shiftDay, weekStart } from "@/features/engagement/streak";

/**
 * 每周挑战的规则（纯函数）。借鉴 Wordle：所有人同一套题、一周一次、分享不剧透；
 * 避开排行榜的副作用：只显示「超过 x% 的参与者」和自己与上周的比较，没有名次、没有降级，
 * 积分只奖励完成（与对错无关）。
 */

/** Everyone's week starts on Monday in this time zone (one set of questions for all). */
export const CHALLENGE_TZ = "Asia/Shanghai";
export const CHALLENGE_SIZE = 5;
export const CHALLENGE_MINUTES = 15;
/** Fewer participants than this (me included): no percentage, which would say too much about the others. */
export const MIN_COMPARE = 5;
/** How far back a missed week can still be done (补做, not compared). */
export const PAST_WEEKS = 6;

export const weekOf = (today: string) => weekStart(today);
export const weekEnd = (week: string) => shiftDay(week, 6);

/** ISO week number of the week starting `week` (a Monday): "2026 年第 50 周". */
export function weekLabel(week: string) {
  const [y, m, d] = week.split("-").map(Number);
  const thursday = new Date(Date.UTC(y, m - 1, d + 3));
  const year = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const firstMonday = Date.UTC(year, 0, 4 - ((jan4.getUTCDay() + 6) % 7));
  const n = Math.floor((thursday.getTime() - firstMonday) / (7 * 86400_000)) + 1;
  return `${year} 年第 ${n} 周`;
}

export type Mark = "right" | "wrong" | "blank";

export type Score = { correct: number; total: number; elapsedMs: number };

const ratio = (s: Score) => (s.total ? s.correct / s.total : 0);

/**
 * "ahead of x % of the others": a smaller share right, or the same share but slower (shares, so
 * results of earlier weeks with another number of questions compare too). Null below MIN_COMPARE.
 */
export function aheadOf(mine: Score, others: Score[]) {
  if (others.length + 1 < MIN_COMPARE) return null;
  const r = ratio(mine);
  const behind = others.filter((o) => ratio(o) < r || (ratio(o) === r && o.elapsedMs > mine.elapsedMs)).length;
  return Math.round((behind / others.length) * 100);
}

/** 和自己比: against the previous attempt and the best one before this. */
export function selfCompare(mine: Score, previous: Score | null, best: Score | null) {
  const better = (a: Score, b: Score) => ratio(a) > ratio(b) || (ratio(a) === ratio(b) && a.elapsedMs < b.elapsedMs);
  return {
    first: !previous,
    /** Right answers more (+) or fewer (−) than last time. */
    delta: previous ? mine.correct - previous.correct : 0,
    /** Seconds faster (+) or slower (−) than last time. */
    faster: previous ? Math.round((previous.elapsedMs - mine.elapsedMs) / 1000) : 0,
    /** At least as good as every earlier attempt. */
    personalBest: !best || !better(best, mine),
  };
}

export const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** What 分享 copies: squares for right / wrong / blank, the score and time — never the questions. */
export function shareText(r: { week: string; trackLabel: string; marks: Mark[]; correct: number; total: number; elapsedMs: number; ahead: number | null; scope?: "week" | "all" | null }, url: string) {
  const squares = r.marks.map((m) => (m === "right" ? "🟩" : m === "wrong" ? "🟥" : "⬜")).join("");
  return [
    `知拾 · 每周挑战 ${weekLabel(r.week)}（${r.trackLabel}）`,
    `${squares} ${r.correct}/${r.total} · 用时 ${clock(r.elapsedMs)}`,
    ...(r.ahead !== null ? [r.scope === "all" ? `超过了往期 ${r.ahead}% 的成绩` : `超过了 ${r.ahead}% 的参与者`] : []),
    url,
  ].join("\n");
}
