import "server-only";
import type { Tx } from "@/lib/db";
import { startOfLocalDay } from "@/lib/time";
import { topicSubtreeIds } from "@/lib/taxonomy";
import { GLANCE_DAYS, GLANCE_MAX, SPRINT_DAYS, sprintItems, summarizeSprint, type MemoryRow, type SprintSummary } from "@/lib/review/sprint";
import { PRACTICE_MAX } from "@/features/practice/practice-config";
import { daysUntil, listPlans, type Plan } from "./service";

/**
 * 面试冲刺: an active plan whose interview date is within SPRINT_DAYS. Today's questions are the
 * plan's least likely remembered on the day (not only what is due), so what the review schedule
 * would bring after the interview comes before it. Ratings update the schedule as usual.
 */
export type Sprint = SprintSummary & {
  planId: string;
  name: string;
  targetRole: string;
  targetDate: string;
  /** 0 = the interview is today. */
  daysLeft: number;
  /** Today's session: the rest of today's share, or a few more once it is done. */
  todayIds: string[];
  /** 考前速览 (the day before and on the day): the weakest questions, answers shown. */
  glanceIds: string[];
};

/** A chosen topic covers its subtopics. */
export async function planTopicIds(tx: Tx, plan: Pick<Plan, "topics">): Promise<string[]> {
  const all = await tx<{ id: string; parentId: string | null }[]>`SELECT id, parent_id FROM topics WHERE ${tx.owner()}`;
  const tree = all.map((t) => ({ ...t, name: "" }));
  return [...new Set(plan.topics.flatMap((t) => topicSubtreeIds(tree, t.id)))];
}

const MORE = 10;

export async function planSprint(tx: Tx, plan: Plan, timezone: string): Promise<Sprint | null> {
  const daysLeft = daysUntil(plan.targetDate, tx.now, timezone);
  if (plan.status !== "active" || daysLeft === null || daysLeft < 0 || daysLeft > SPRINT_DAYS || !plan.targetDate) return null;
  const topicIds = await planTopicIds(tx, plan);
  const rows = topicIds.length
    ? await tx<MemoryRow[]>`
        SELECT q.id, rs.stability, rs.last_reviewed_at, rs.due_at
        FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
        WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND q.topic_id IN ${tx.in(topicIds)}`
    : [];
  const todayStart = startOfLocalDay(tx.now, timezone);
  // The interview's morning: the start of that day in the user's time zone.
  const interviewAt = new Date(todayStart.getTime() + daysLeft * 86400_000);
  const s = summarizeSprint(
    sprintItems(
      rows.map((r) => ({ ...r, stability: r.stability === null ? null : Number(r.stability), lastReviewedAt: r.lastReviewedAt ? new Date(r.lastReviewedAt) : null, dueAt: r.dueAt ? new Date(r.dueAt) : null })),
      interviewAt,
      todayStart,
    ),
    daysLeft,
  );
  const left = s.todayTarget - s.doneToday;
  return {
    ...s,
    planId: plan.id,
    name: plan.name,
    targetRole: plan.targetRole,
    targetDate: plan.targetDate,
    daysLeft,
    todayIds: s.next.slice(0, Math.min(PRACTICE_MAX, left > 0 ? left : MORE)),
    glanceIds: daysLeft <= GLANCE_DAYS ? s.next.slice(0, GLANCE_MAX) : [],
  };
}

/** The sprint closest to its interview day, if any (for the Today page and reminders). */
export async function currentSprint(tx: Tx, timezone: string): Promise<Sprint | null> {
  for (const plan of await listPlans(tx, "active")) {
    // listPlans is ordered by target date; past dates come first and are skipped.
    const s = await planSprint(tx, plan, timezone);
    if (s) return s;
  }
  return null;
}

/** How the countdown reads: 还有 N 天 / 明天就是 / 就是今天. */
export function countdownText(daysLeft: number) {
  return daysLeft === 0 ? "就是今天" : daysLeft === 1 ? "明天就是" : `还有 ${daysLeft} 天`;
}
