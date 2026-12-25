import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion } from "@/features/questions/service";
import { daysUntil, getPlan, listPlans, type Plan } from "./service";
import { retroLines } from "./retro-lines";

/**
 * 面试复盘: once a plan's interview date has passed, Today asks how it went and what was asked.
 * The questions go into the library at once — new, starred, tagged 面试真题, with the plan in
 * their source — so the real interview's questions are the next ones to learn; the answers can
 * be written later. Then the plan is archived (also when the review is skipped).
 */

/** Asked for this many days after the interview; after that the plan just stays as it is. */
export const RETRO_DAYS = 14;
export const RETRO_TAG = "面试真题";
export const MAX_RETRO_QUESTIONS = 30;
const PLACEHOLDER = "待补充：面试中被问到，答案还没整理。";

export const OUTCOMES = { passed: "通过了", waiting: "等结果", failed: "没通过", private: "不方便说" } as const;
export type Outcome = keyof typeof OUTCOMES;

export type PendingRetro = { planId: string; name: string; targetRole: string; targetDate: string; daysAgo: number };

/**
 * Active plans whose interview was 1–RETRO_DAYS days ago and that have no review yet. A plan used
 * by an application with rounds (求职进度) is not asked about: each round has its own 复盘.
 */
export async function pendingRetros(tx: Tx, timezone: string): Promise<PendingRetro[]> {
  const reviewed = new Set(
    (await tx<{ id: string }[]>`SELECT id FROM study_plans WHERE ${tx.owner()} AND (review_outcome IS NOT NULL OR ${withRounds(tx)})`).map((r) => r.id),
  );
  const out: PendingRetro[] = [];
  for (const p of await listPlans(tx, "active")) {
    const d = daysUntil(p.targetDate, tx.now, timezone);
    if (d === null || d >= 0 || d < -RETRO_DAYS || reviewed.has(p.id) || !p.targetDate) continue;
    out.push({ planId: p.id, name: p.name, targetRole: p.targetRole, targetDate: p.targetDate, daysAgo: -d });
  }
  return out;
}

/** Plans followed by the rounds of an application (求职进度). */
export const withRounds = (tx: Tx) =>
  tx`EXISTS (SELECT 1 FROM job_applications j JOIN job_rounds r ON r.job_id = j.id WHERE j.plan_id = study_plans.id AND r.starts_at IS NOT NULL AND r.outcome <> 'cancelled')`;

export const retroInput = z.object({
  outcome: z.enum(["passed", "waiting", "failed", "private", "skipped"]),
  /** Asked questions, one per line (a few words are enough). */
  questions: z.string().max(20_000).default(""),
  note: z.string().trim().max(1000, "感受最多 1000 字").default(""),
});

export const sourceOf = (plan: Pick<Plan, "name" | "targetDate">) => `「${plan.name}」面试真题 · ${plan.targetDate ?? ""}`.slice(0, 500);

/** Puts the questions someone was asked (one per line) into the library: new, starred, tagged 面试真题. */
export async function saveAsked(tx: Tx, ownerId: string, questions: string, { topic, sourceNote }: { topic: string; sourceNote: string }) {
  const lines = retroLines(questions);
  if (lines.length > MAX_RETRO_QUESTIONS) throw new ActionFailure("VALIDATION", `一次最多记 ${MAX_RETRO_QUESTIONS} 道题。`, { fieldErrors: { questions: "题目太多" } });
  if (lines.some((l) => l.length > 500)) throw new ActionFailure("VALIDATION", "每道题最多 500 字，详细内容之后再补。", { fieldErrors: { questions: "有一行太长" } });
  const ids: string[] = [];
  let existing = 0;
  for (const prompt of lines) {
    // Already in the library (same text): starred again rather than copied.
    const [same] = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND prompt = ${prompt} AND archived_at IS NULL`;
    let id = same?.id;
    if (id) existing++;
    else {
      const data = questionInput.parse({ type: "essay", prompt, answerMd: PLACEHOLDER, topic, tags: [RETRO_TAG], sourceNote });
      id = (await createQuestion(tx, ownerId, data)).id;
    }
    await tx`UPDATE questions SET starred_at = COALESCE(starred_at, ${tx.now}) WHERE ${tx.owner()} AND id = ${id}`;
    ids.push(id);
  }
  return { ids, created: ids.length - existing, existing };
}

/** Saves the review: the questions into the library, the plan archived. Returns the new questions. */
export async function saveRetro(tx: Tx, ownerId: string, planId: string, input: z.output<typeof retroInput>) {
  const plan = await getPlan(tx, planId);
  if (!plan) throw new ActionFailure("NOT_FOUND", "学习计划不存在。");
  const [row] = await tx<{ reviewOutcome: string | null }[]>`SELECT review_outcome FROM study_plans WHERE ${tx.owner()} AND id = ${planId}`;
  if (row?.reviewOutcome) throw new ActionFailure("CONFLICT", "这个计划已经复盘过了。");
  if (input.outcome === "skipped" && input.questions.trim()) throw new ActionFailure("VALIDATION", "跳过复盘时不保存题目。");
  const asked = await saveAsked(tx, ownerId, input.questions, { topic: plan.topics[0]?.name ?? "", sourceNote: sourceOf(plan) });
  await tx`
    UPDATE study_plans SET review_outcome = ${input.outcome}, review_note = ${input.note}, reviewed_at = ${tx.now}, status = 'archived',
      updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${planId}`;
  return asked;
}

export type Retro = { outcome: Outcome | "skipped"; note: string; reviewedAt: Date; questionIds: string[] };

/** A reviewed plan's 复盘 (its page shows it). */
export async function planRetro(tx: Tx, plan: Pick<Plan, "id" | "name" | "targetDate">): Promise<Retro | null> {
  const [r] = await tx<{ reviewOutcome: Outcome | "skipped" | null; reviewNote: string; reviewedAt: Date | null }[]>`
    SELECT review_outcome, review_note, reviewed_at FROM study_plans WHERE ${tx.owner()} AND id = ${plan.id}`;
  if (!r?.reviewOutcome || !r.reviewedAt) return null;
  const qs = await tx<{ id: string }[]>`
    SELECT id FROM questions WHERE ${tx.owner()} AND source_note = ${sourceOf(plan)} AND archived_at IS NULL ORDER BY created_at, id`;
  return { outcome: r.reviewOutcome, note: r.reviewNote, reviewedAt: new Date(r.reviewedAt), questionIds: qs.map((q) => q.id) };
}
