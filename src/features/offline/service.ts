import "server-only";
import { keepsOptionOrder, shuffled, type AnswerKey, type ChoiceOption, type QuestionType } from "@/lib/question-types";
import { recordAttempt } from "@/features/wrongbook/service";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { recordQuestionRating } from "@/features/review/service";
import { loadSchedulerConfig } from "@/features/review/service";

/**
 * Offline packs (P1): a chosen set of questions is downloaded to the device (IndexedDB), practised
 * without a connection, and the ratings are synced later. The server only accepts offline
 * ratings for packs it issued to this account, with a rating time inside the pack's lifetime,
 * and with the review-state version the pack was issued with — so a question rated on another
 * device in the meantime is reported as a conflict instead of being overwritten.
 */
export const PACK_MAX = 200;

export const packRequest = z.preprocess(
  // An offline page cached before scope and topics took several values still sends `mode` and a single `topic`.
  (v) => {
    if (!v || typeof v !== "object") return v;
    const o = v as Record<string, unknown>;
    return {
      ...o,
      ...("topic" in o && !("topics" in o) ? { topics: [o.topic] } : {}),
      ...("scope" in o ? {} : { scope: o.mode === "all" ? [] : o.mode === "starred" ? ["starred"] : ["due"] }),
    };
  },
  z.object({
    /** Due-or-new and/or starred questions (any of them); none: every question. */
    scope: z.array(z.enum(["due", "starred"])).max(2).default(["due"]),
    /** Any of these topics (exactly these, not their subtopics); none: every topic. */
    topics: z.array(z.uuid()).max(100).default([]),
    size: z.coerce.number().int().min(1).max(PACK_MAX).default(50),
  }),
);
export type PackRequest = z.output<typeof packRequest>;

export type PackQuestion = {
  id: string;
  type: QuestionType;
  /** Choice options, already shuffled for this pack. Answer keys are included: the pack is the owner's own data. */
  options: ChoiceOption[] | null;
  /** Option ids as authored: answers revealed on the device return to this order. */
  authoredOrder?: string[] | null;
  answerKey: AnswerKey | null;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  pitfallsMd: string;
  topicName: string | null;
  difficulty: string;
  stateVersion: number;
  isNew: boolean;
};

export type OfflinePack = { packId: string; name: string; issuedAt: string; questions: PackQuestion[] };

export async function issuePack(tx: Tx, ownerId: string, req: PackRequest): Promise<OfflinePack> {
  const topic = req.topics.length ? tx`AND q.topic_id IN ${tx.in(req.topics)}` : tx``;
  const any = req.scope.map((s) => (s === "starred" ? tx`q.starred_at IS NOT NULL` : tx`(rs.due_at IS NULL OR rs.due_at <= ${tx.now})`));
  const mode = any.length ? tx`AND (${tx.join(any, " OR ")})` : tx``;
  const questions = await tx<PackQuestion[]>`
    SELECT q.id, q.type, q.options, q.answer_key, q.prompt, q.key_points_md, q.answer_md, q.pitfalls_md, t.name AS topic_name, q.difficulty,
      COALESCE(rs.version, 0) AS state_version, (rs.due_at IS NULL) AS is_new
    FROM questions q
    LEFT JOIN topics t ON t.id = q.topic_id
    LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL ${topic} ${mode}
    ORDER BY CASE WHEN rs.due_at <= ${tx.now} THEN 0 WHEN rs.due_at IS NULL THEN 1 ELSE 2 END, rs.due_at, q.created_at, q.id
    LIMIT ${req.size}`;
  let topicName = "全部专题";
  if (req.topics.length) {
    const found = await tx<{ name: string }[]>`SELECT name FROM topics WHERE ${tx.owner()} AND id IN ${tx.in(req.topics)} ORDER BY name`;
    if (found.length !== new Set(req.topics).size) throw new ActionFailure("NOT_FOUND", "专题不存在。");
    topicName = found.length > 2 ? `${found[0].name} 等 ${found.length} 个专题` : found.map((t) => t.name).join("、");
  }
  const label = req.scope.length ? [...new Set(req.scope)].map((s) => ({ due: "到期与新题", starred: "收藏" })[s]).join("、") : "全部题目";
  const name = `${topicName} · ${label}`.slice(0, 100);
  const [pack] = await tx<{ id: string }[]>`
    INSERT INTO offline_packs (owner_id, name, question_count, filter, created_at)
    VALUES (${ownerId}, ${name}, ${questions.length}, ${tx.json(req)}, ${tx.now}) RETURNING id`;
  // Packs are small snapshots; keep the 20 most recent per account.
  await tx`
    DELETE FROM offline_packs WHERE ${tx.owner()} AND id NOT IN (
      SELECT id FROM (
        SELECT id FROM offline_packs WHERE ${tx.owner()} ORDER BY created_at DESC LIMIT 20
      ) recent_packs)`;
  for (const q of questions) {
    q.authoredOrder = q.options?.map((o) => o.id) ?? null;
    if (q.options && !keepsOptionOrder(q.options, q.answerKey)) q.options = shuffled(q.options, `${pack.id}:${q.id}`);
  }
  return { packId: pack.id, name, issuedAt: tx.now.toISOString(), questions };
}

export const offlineRating = z.object({
  requestId: z.uuid(),
  packId: z.uuid(),
  questionId: z.uuid(),
  rating: z.enum(["again", "hard", "good"]),
  reviewedAt: z.iso.datetime({ offset: true }),
  expectedStateVersion: z.number().int().min(0),
});
export type OfflineRating = z.output<typeof offlineRating>;

export type SyncResult = { requestId: string; status: "applied" | "replayed" | "conflict" | "invalid"; message?: string; nextDueAt?: string };

const SKEW_MS = 5 * 60_000;

/** Applies queued offline ratings in the order they were made; each one is its own transaction. */
export async function syncOfflineRatings(userId: string, ratings: OfflineRating[]): Promise<SyncResult[]> {
  const out: SyncResult[] = [];
  const sorted = [...ratings].sort((a, b) => Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt));
  for (const r of sorted) {
    try {
      out.push(await withUser(userId, (tx) => applyOne(tx, userId, r)));
    } catch (err) {
      if (!(err instanceof ActionFailure)) throw err;
      out.push({
        requestId: r.requestId,
        status: err.code === "CONFLICT" ? "conflict" : "invalid",
        message: err.extra?.reason === "STATE_VERSION" ? "这道题在其他设备上已有新的自评，这条离线自评没有计入。" : err.message,
      });
    }
  }
  return out;
}

async function applyOne(tx: Tx, userId: string, r: OfflineRating): Promise<SyncResult> {
  const [prior] = await tx<{ nextDueAt: Date; questionId: string }[]>`
    SELECT next_due_at, question_id FROM review_logs WHERE ${tx.owner()} AND request_id = ${r.requestId}`;
  if (prior) {
    if (prior.questionId !== r.questionId) throw new ActionFailure("VALIDATION", "请求标识重复。");
    return { requestId: r.requestId, status: "replayed", nextDueAt: prior.nextDueAt.toISOString() };
  }
  const [pack] = await tx<{ createdAt: Date }[]>`SELECT created_at FROM offline_packs WHERE ${tx.owner()} AND id = ${r.packId}`;
  if (!pack) throw new ActionFailure("VALIDATION", "离线题包已失效（可能已被更新的题包替换），这条自评没有计入。");
  const at = new Date(r.reviewedAt);
  if (at.getTime() < pack.createdAt.getTime() - SKEW_MS || at.getTime() > tx.now.getTime() + SKEW_MS) {
    throw new ActionFailure("VALIDATION", "自评时间不在题包有效期内，这条自评没有计入。请检查设备时间。");
  }
  const [q] = await tx<{ archivedAt: Date | null }[]>`SELECT archived_at FROM questions WHERE ${tx.owner()} AND id = ${r.questionId}`;
  if (!q) throw new ActionFailure("VALIDATION", "题目已不存在。");
  if (q.archivedAt) throw new ActionFailure("VALIDATION", "题目已归档，这条自评没有计入。");
  const res = await recordQuestionRating(tx, userId, {
    questionId: r.questionId,
    rating: r.rating,
    requestId: r.requestId,
    expectedStateVersion: r.expectedStateVersion,
    source: "offline",
    // The device's time (never later than the server's) so intervals start when the rating was made.
    reviewedAt: at.getTime() > tx.now.getTime() ? tx.now : at,
    config: await loadSchedulerConfig(tx),
  });
  await recordAttempt(tx, userId, r.questionId, r.rating === "again" ? "wrong" : r.rating === "good" ? "right" : "unsure", "practice");
  return { requestId: r.requestId, status: "applied", nextDueAt: res.nextDueAt.toISOString() };
}
