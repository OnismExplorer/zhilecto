import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { isOfficialBank, type BankQuestionData } from "@/features/banks/service";
import { jsonOrNull } from "@/features/questions/service";
import { award } from "@/features/points/service";
import { POINTS } from "@/features/points/catalog";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";
import { notify } from "@/features/notifications/service";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";

/**
 * Contributions: a learner offers one of their own questions to an official bank (as it is at
 * that moment); an administrator approves it — it joins the bank, credited to its author, and
 * the author earns points — or returns it with a note. Everyone sees only their own; reviewing
 * runs on the schema-owner connection after the caller is confirmed as an administrator.
 */

export const contributeInput = z.object({
  questionId: z.uuid(),
  bankId: z.uuid(),
  note: z.string().trim().max(500).default(""),
});

export type ContributionStatus = "pending" | "approved" | "rejected" | "withdrawn";
export type Contribution = {
  id: string;
  bankId: string;
  bankName: string;
  questionId: string | null;
  prompt: string;
  status: ContributionStatus;
  note: string;
  reviewNote: string;
  points: number;
  createdAt: Date;
  reviewedAt: Date | null;
};

/** The question as a bank question (content only; no learning data). */
async function snapshot(tx: Tx, questionId: string): Promise<BankQuestionData | null> {
  const [q] = await tx<{ type: QuestionType; prompt: string; options: ChoiceOption[] | null; answerKey: AnswerKey | null; keyPointsMd: string; answerMd: string; pitfallsMd: string; difficulty: BankQuestionData["difficulty"]; topicName: string | null; archivedAt: Date | null }[]>`
    SELECT q.type, q.prompt, q.options, q.answer_key, q.key_points_md, q.answer_md, q.pitfalls_md, q.difficulty, t.name AS topic_name, q.archived_at
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id WHERE ${tx.owner("q")} AND q.id = ${questionId}`;
  if (!q || q.archivedAt) return null;
  const tags = await tx<{ name: string }[]>`
    SELECT tg.name FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id WHERE ${tx.owner("qt")} AND qt.question_id = ${questionId}`;
  return {
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    answerKey: q.answerKey,
    keyPointsMd: q.keyPointsMd,
    answerMd: q.answerMd,
    pitfallsMd: q.pitfallsMd,
    difficulty: q.difficulty,
    topicName: q.topicName ?? "",
    tagNames: tags.map((t) => t.name).slice(0, 10),
  };
}

export async function contribute(tx: Tx, ownerId: string, input: z.output<typeof contributeInput>) {
  if (!(await isOfficialBank(tx, input.bankId))) throw new ActionFailure("NOT_FOUND", "只能投稿到官方题库。");
  const payload = await snapshot(tx, input.questionId);
  if (!payload) throw new ActionFailure("NOT_FOUND", "题目不存在或已归档。");
  const [dup] = await tx`
    SELECT 1 FROM bank_contributions WHERE ${tx.owner()} AND bank_id = ${input.bankId} AND question_id = ${input.questionId} AND status IN ('pending', 'approved')`;
  if (dup) throw new ActionFailure("CONFLICT", "这道题已经投稿到这个题库了。");
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO bank_contributions (owner_id, bank_id, question_id, payload, note, created_at)
    VALUES (${ownerId}, ${input.bankId}, ${input.questionId}, ${tx.json(payload)}, ${input.note}, ${tx.now}) RETURNING id`;
  return row;
}

export async function listMyContributions(tx: Tx): Promise<Contribution[]> {
  const rows = await tx<(Omit<Contribution, "prompt" | "bankName"> & { payload: BankQuestionData; bankName: string | null })[]>`
    SELECT c.id, c.bank_id, b.name AS bank_name, c.question_id, c.payload, c.status, c.note, c.review_note, c.points, c.created_at, c.reviewed_at
    FROM bank_contributions c LEFT JOIN banks b ON b.id = c.bank_id
    WHERE ${tx.owner("c")} ORDER BY c.created_at DESC LIMIT 200`;
  return rows.map(({ payload, ...r }) => ({ ...r, bankName: r.bankName ?? "（题库已删除）", prompt: payload.prompt }));
}

export async function withdrawContribution(tx: Tx, id: string) {
  const res = await tx`UPDATE bank_contributions SET status = 'withdrawn' WHERE ${tx.owner()} AND id = ${id} AND status = 'pending'`;
  if (!res.count) throw new ActionFailure("CONFLICT", "只能撤回待审核的投稿。");
}

// ---------------------------------------------------------------------------
// Review (schema-owner connection; the caller checked the administrator first)
// ---------------------------------------------------------------------------

export type PendingContribution = {
  id: string;
  contributor: string;
  bankId: string;
  bankName: string;
  category: string;
  note: string;
  payload: BankQuestionData;
  createdAt: Date;
  /** Questions of the bank whose prompt starts the same way (a hint of a duplicate). */
  similar: string[];
};

const promptKey = (p: string) => p.replace(/[\s\p{P}*_`#>-]+/gu, "").slice(0, 12);

export async function listPending(admin: Tx): Promise<PendingContribution[]> {
  const rows = await admin<(Omit<PendingContribution, "similar" | "contributor"> & { displayName: string | null; email: string })[]>`
    SELECT c.id, c.bank_id, b.name AS bank_name, b.category, c.note, c.payload, c.created_at, u.display_name, u.email
    FROM bank_contributions c JOIN banks b ON b.id = c.bank_id JOIN users u ON u.id = c.owner_id
    WHERE c.status = 'pending' ORDER BY c.created_at LIMIT 100`;
  const out: PendingContribution[] = [];
  for (const { displayName, email, ...r } of rows) {
    const key = promptKey(r.payload.prompt);
    const existing = await admin<{ prompt: string }[]>`SELECT prompt FROM bank_questions WHERE bank_id = ${r.bankId} AND archived_at IS NULL`;
    out.push({
      ...r,
      contributor: displayName || email.split("@")[0],
      similar: key.length >= 4 ? existing.filter((q) => promptKey(q.prompt).startsWith(key.slice(0, 8))).map((q) => q.prompt.slice(0, 120)).slice(0, 3) : [],
    });
  }
  return out;
}

export async function pendingCount(admin: Tx) {
  const [row] = await admin<{ n: number }[]>`SELECT count(*) AS n FROM bank_contributions WHERE status = 'pending'`;
  return Number(row.n);
}

/** Accepts a contribution: the question joins the bank (its subscribers get it on their next sync) and the author earns points. */
export async function approveContribution(admin: Tx, reviewerId: string, id: string, reviewNote = "") {
  const actor = await requireAdminActor(admin, reviewerId, "contributions.review");
  const [c] = await admin<{ ownerId: string; bankId: string; payload: BankQuestionData; status: ContributionStatus }[]>`
    SELECT owner_id, bank_id, payload, status FROM bank_contributions WHERE id = ${id}${admin.forUpdate()}`;
  if (!c) throw new ActionFailure("NOT_FOUND", "投稿不存在。");
  if (c.status !== "pending") throw new ActionFailure("CONFLICT", "这条投稿已经处理过了。");
  const p = c.payload;
  const [bq] = await admin<{ id: string }[]>`
    INSERT INTO bank_questions (bank_id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty, topic_name,
      tag_names, created_by, updated_by, contributed_by, created_at, updated_at)
    VALUES (${c.bankId}, ${p.type}, ${p.prompt}, ${jsonOrNull(admin, p.options)}, ${jsonOrNull(admin, p.answerKey)}, ${p.keyPointsMd}, ${p.answerMd}, ${p.pitfallsMd},
      ${p.difficulty}, ${p.topicName}, ${admin.json(p.tagNames)}, ${c.ownerId}, ${reviewerId}, ${c.ownerId}, ${admin.now}, ${admin.now})
    RETURNING id`;
  await admin`UPDATE banks SET updated_at = ${admin.now} WHERE id = ${c.bankId}`;
  let points = 0;
  if (await award(admin, c.ownerId, "contribution", id, POINTS.contribution)) points += POINTS.contribution;
  if (await award(admin, c.ownerId, "first_contribution", "once", POINTS.firstContribution)) points += POINTS.firstContribution;
  await admin`
    UPDATE bank_contributions SET status = 'approved', review_note = ${reviewNote.slice(0, 500)}, reviewed_at = ${admin.now},
      bank_question_id = ${bq.id}, points = ${points}
    WHERE id = ${id}`;
  await audit(admin, actor, "contribution.approve", { id, label: p.prompt.slice(0, 80) }, { points });
  await notify(admin, c.ownerId, {
    kind: "contribution",
    title: "投稿已被收录",
    body: `「${p.prompt.slice(0, 40)}」已加入官方题库${points ? `，获得 ${points} 积分` : ""}。${reviewNote ? `管理员留言：${reviewNote.slice(0, 200)}` : ""}`,
    href: "/contributions",
  });
  return { bankQuestionId: bq.id, points, ownerId: c.ownerId };
}

export async function rejectContribution(admin: Tx, reviewerId: string, id: string, reviewNote: string) {
  const actor = await requireAdminActor(admin, reviewerId, "contributions.review");
  if (!reviewNote.trim()) throw new ActionFailure("VALIDATION", "请写一句退回的原因，方便投稿人修改。", { fieldErrors: { reviewNote: "请填写原因" } });
  const [c] = await admin<{ ownerId: string; payload: BankQuestionData }[]>`
    SELECT owner_id, payload FROM bank_contributions WHERE id = ${id} AND status = 'pending'${admin.forUpdate()}`;
  if (!c) throw new ActionFailure("CONFLICT", "这条投稿已经处理过了。");
  await admin`
    UPDATE bank_contributions SET status = 'rejected', review_note = ${reviewNote.slice(0, 500)}, reviewed_at = ${admin.now}
    WHERE id = ${id}`;
  await audit(admin, actor, "contribution.reject", { id, label: c.payload.prompt.slice(0, 80) });
  await notify(admin, c.ownerId, {
    kind: "contribution",
    title: "投稿被退回",
    body: `「${c.payload.prompt.slice(0, 40)}」：${reviewNote.slice(0, 300)}`,
    href: "/contributions",
  });
}
