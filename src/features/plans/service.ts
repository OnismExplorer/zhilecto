import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { startOfLocalDay } from "@/lib/time";
import { topicStats, type TopicStat } from "@/features/insights/service";
import { topicSubtreeIds } from "@/lib/taxonomy";

/**
 * Study plans (P1 "按目标岗位组织学习计划"): a named goal (e.g. a target role and interview
 * date) over a set of topics, with a daily rating goal. Progress is derived from real review data.
 */
export const planInput = z.object({
  name: z.string().trim().min(1, "请填写计划名称").max(60, "名称最多 60 字"),
  targetRole: z.string().trim().max(60, "最多 60 字").default(""),
  targetDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式应为 YYYY-MM-DD")
    .transform((v) => v || null)
    .prefault(""),
  dailyGoal: z.coerce.number().int().min(1, "至少 1").max(100, "最多 100"),
  notes: z.string().max(2000, "备注最多 2000 字").default(""),
  topicIds: z.array(z.uuid()).min(1, "至少选择一个专题").max(50),
});
export type PlanData = z.output<typeof planInput>;

export type Plan = {
  id: string;
  name: string;
  targetRole: string;
  targetDate: string | null;
  dailyGoal: number;
  notes: string;
  status: "active" | "archived";
  version: number;
  updatedAt: Date;
  topics: { id: string; name: string }[];
};

export type PlanProgress = Plan & {
  stats: TopicStat[];
  questions: number;
  reviewed: number;
  due: number;
  ratedToday: number;
  daysLeft: number | null;
};

async function attachTopics(tx: Tx, plans: Omit<Plan, "topics">[]): Promise<Plan[]> {
  if (!plans.length) return [];
  const rows = await tx<{ planId: string; id: string; name: string }[]>`
    SELECT pt.plan_id, t.id, t.name FROM study_plan_topics pt JOIN topics t ON t.id = pt.topic_id
    WHERE ${tx.owner("pt")} AND pt.plan_id IN ${tx.in(plans.map((p) => p.id))} ORDER BY t.sort_order, lower(t.name)`;
  return plans.map((p) => ({ ...p, topics: rows.filter((r) => r.planId === p.id).map(({ id, name }) => ({ id, name })) }));
}

export async function listPlans(tx: Tx, status: "active" | "archived" | "all" = "active"): Promise<Plan[]> {
  const filter = status === "all" ? tx`` : tx`AND status = ${status}`;
  const plans = await tx<Omit<Plan, "topics">[]>`
    SELECT id, name, target_role, CAST(target_date AS TEXT) AS target_date, daily_goal, notes, status, version, updated_at
    FROM study_plans WHERE ${tx.owner()} ${filter}
    ORDER BY CASE WHEN target_date IS NULL THEN 1 ELSE 0 END, target_date, created_at`;
  return attachTopics(tx, plans);
}

export async function getPlan(tx: Tx, id: string): Promise<Plan | null> {
  const [p] = await tx<Omit<Plan, "topics">[]>`
    SELECT id, name, target_role, CAST(target_date AS TEXT) AS target_date, daily_goal, notes, status, version, updated_at
    FROM study_plans WHERE ${tx.owner()} AND id = ${id}`;
  return p ? (await attachTopics(tx, [p]))[0] : null;
}

/** Calendar days from today (user's time zone) until the target date; negative once past. */
export function daysUntil(targetDate: string | null, now: Date, timezone: string): number | null {
  if (!targetDate) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return Math.round((Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
}

export async function planProgress(tx: Tx, plan: Plan, timezone: string): Promise<PlanProgress> {
  // A chosen topic covers its subtopics.
  const all = await tx<{ id: string; parentId: string | null }[]>`SELECT id, parent_id FROM topics WHERE ${tx.owner()}`;
  const tree = all.map((t) => ({ ...t, name: "" }));
  const topicIds = [...new Set(plan.topics.flatMap((t) => topicSubtreeIds(tree, t.id)))];
  const stats = topicIds.length ? await topicStats(tx, topicIds) : [];
  const [{ n }] = topicIds.length
    ? await tx<{ n: number }[]>`
        SELECT count(*) AS n FROM review_logs l JOIN questions q ON q.id = l.question_id
        WHERE ${tx.owner("l")} AND l.reviewed_at >= ${startOfLocalDay(tx.now, timezone)} AND q.topic_id IN ${tx.in(topicIds)}`
    : [{ n: 0 }];
  return {
    ...plan,
    stats,
    questions: stats.reduce((a, s) => a + s.questions, 0),
    reviewed: stats.reduce((a, s) => a + s.reviewed, 0),
    due: stats.reduce((a, s) => a + s.due, 0),
    ratedToday: n,
    daysLeft: daysUntil(plan.targetDate, tx.now, timezone),
  };
}

async function setTopics(tx: Tx, ownerId: string, planId: string, topicIds: string[]) {
  await tx`DELETE FROM study_plan_topics WHERE ${tx.owner()} AND plan_id = ${planId}`;
  const unique = [...new Set(topicIds)];
  if (unique.length) await tx`INSERT INTO study_plan_topics ${tx.values(unique.map((topicId) => ({ ownerId, planId, topicId })))}`;
}

export async function createPlan(tx: Tx, ownerId: string, data: PlanData) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO study_plans (owner_id, name, target_role, target_date, daily_goal, notes, created_at, updated_at)
    VALUES (${ownerId}, ${data.name}, ${data.targetRole}, ${data.targetDate}, ${data.dailyGoal}, ${data.notes}, ${tx.now}, ${tx.now})
    RETURNING id`;
  await setTopics(tx, ownerId, row.id, data.topicIds);
  return row;
}

export async function updatePlan(tx: Tx, ownerId: string, id: string, expectedVersion: number, data: PlanData) {
  const res = await tx<{ version: number }[]>`
    UPDATE study_plans SET name = ${data.name}, target_role = ${data.targetRole}, target_date = ${data.targetDate},
      daily_goal = ${data.dailyGoal}, notes = ${data.notes}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${id} AND version = ${expectedVersion}
    RETURNING version`;
  if (!res.length) {
    const [exists] = await tx`SELECT 1 FROM study_plans WHERE ${tx.owner()} AND id = ${id}`;
    throw exists
      ? new ActionFailure("CONFLICT", "这个计划已在其他地方修改，请刷新后再编辑。")
      : new ActionFailure("NOT_FOUND", "计划不存在。");
  }
  await setTopics(tx, ownerId, id, data.topicIds);
  return res[0];
}

export async function setPlanStatus(tx: Tx, id: string, status: "active" | "archived") {
  const res = await tx`
    UPDATE study_plans SET status = ${status}, updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
  if (!res.count) throw new ActionFailure("NOT_FOUND", "计划不存在。");
}

export async function deletePlan(tx: Tx, id: string) {
  await tx`DELETE FROM study_plans WHERE ${tx.owner()} AND id = ${id}`;
}
