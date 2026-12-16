import { shiftDay, weekStart } from "@/features/engagement/streak";

/**
 * 学习小组的规则（纯函数）。
 *
 * - 一起连续：某一天，当天已在组里的成员中至少有 quorum 人学习过（休息卡保住的一天也算），
 *   这一天就算「一起学了」。quorum = max(2, ⌈人数 / 2⌉)：两三个人时要两人，五六个人时要三人，
 *   所以一个人偶尔缺席不会让全组前功尽弃（避免 Habitica 式的连坐）。
 * - 合作目标：本周一起完成「每人目标 × 在学人数」次学习。7 天没学、且入组超过 7 天的成员
 *   算「休息中」，不计入目标人数（但他们学了照样算进进度），不会拖累别人。
 */

export const MAX_MEMBERS = 6;
export const MAX_GROUPS = 5;
/** Away this many days (and in the group longer than that) counts as 休息中. */
export const RESTING_DAYS = 7;

export type MemberDays = {
  /** The day the member joined (YYYY-MM-DD, the group's time zone). */
  joinedDay: string;
  /** Studied (or covered by a 休息卡) on this day. */
  studied: (day: string) => boolean;
};

export const quorum = (present: number) => Math.max(2, Math.ceil(present / 2));

/** How many of those in the group that day studied, and how many were needed. */
export function dayTally(members: MemberDays[], day: string) {
  const present = members.filter((m) => m.joinedDay <= day);
  return { present: present.length, studied: present.filter((m) => m.studied(day)).length, needed: quorum(present.length) };
}

export const dayTogether = (members: MemberDays[], day: string) => {
  const t = dayTally(members, day);
  return t.present >= 2 && t.studied >= t.needed;
};

/** Days studied together in a row, ending today (or yesterday while today is still open). */
export function togetherStreak(members: MemberDays[], today: string) {
  if (!members.length) return 0;
  const first = members.map((m) => m.joinedDay).sort()[0];
  let streak = 0;
  let cursor = dayTogether(members, today) ? today : shiftDay(today, -1);
  while (cursor >= first && dayTogether(members, cursor)) {
    streak++;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

export type MemberWeek = { joinedDay: string; counts: Map<string, number> };

/** Resting: nothing in the last RESTING_DAYS days and in the group longer than that. */
export function resting(m: MemberWeek, today: string) {
  if (m.joinedDay > shiftDay(today, -RESTING_DAYS)) return false;
  for (let i = 0; i < RESTING_DAYS; i++) if ((m.counts.get(shiftDay(today, -i)) ?? 0) > 0) return false;
  return true;
}

export function weekCount(counts: Map<string, number>, today: string) {
  const from = weekStart(today);
  let n = 0;
  for (const [day, c] of counts) if (day >= from && day <= today) n += c;
  return n;
}

/** This week's 合作目标: progress of everyone against the per-member target times those studying. */
export function weeklyGoal(members: MemberWeek[], today: string, perMember: number) {
  const active = members.filter((m) => !resting(m, today)).length;
  const target = perMember * Math.max(1, active);
  const done = members.reduce((s, m) => s + weekCount(m.counts, today), 0);
  return { target, done, active, weekStart: weekStart(today) };
}
