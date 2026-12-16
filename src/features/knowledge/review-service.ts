import "server-only";
import { bumpActivity } from "@/features/engagement/service";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { applyRating, type Rating, type ReviewState } from "@/lib/review/scheduler";
import { loadSchedulerConfig } from "@/features/review/service";
import { inTopicTree } from "@/features/taxonomy/service";

/**
 * Knowledge review cards (P1): each knowledge item can be reviewed on its own — recall the
 * points from the title, reveal the summary and body, rate yourself. Same scheduler and rules
 * as questions, separate state and history. The queue is recomputed on every visit (rated
 * cards are no longer due), so leaving mid-way never loses progress.
 */
export type KnowledgeCard = {
  id: string;
  title: string;
  summary: string;
  bodyMd: string;
  topicName: string | null;
  isNew: boolean;
  stateVersion: number;
  reviewCount: number;
  dueAt: Date | null;
  previews: Record<Rating, number>;
};

type CardRow = Omit<KnowledgeCard, "previews"> & ReviewState & { version: number | null };

export const CARD_SESSION_SIZE = 10;

export async function knowledgeCounts(tx: Tx) {
  const [row] = await tx<{ due: number; fresh: number }[]>`
    SELECT
      count(*) FILTER (WHERE s.due_at <= ${tx.now}) AS due,
      count(*) FILTER (WHERE s.knowledge_id IS NULL OR s.due_at IS NULL) AS fresh
    FROM knowledge_items k LEFT JOIN knowledge_review_states s ON s.knowledge_id = k.id
    WHERE ${tx.owner("k")} AND k.archived_at IS NULL`;
  return row;
}

/** Due cards first (earliest due), then new cards (oldest first), optionally within one topic. */
export async function knowledgeQueue(tx: Tx, opts: { topic?: string; size?: number } = {}): Promise<KnowledgeCard[]> {
  const size = opts.size ?? CARD_SESSION_SIZE;
  const topic = opts.topic ? tx`AND ${inTopicTree(tx, "k.topic_id", [opts.topic])}` : tx``;
  const rows = await tx<CardRow[]>`
    SELECT k.id, k.title, k.summary, k.body_md, t.name AS topic_name, (s.due_at IS NULL) AS is_new,
      COALESCE(s.version, 0) AS state_version, COALESCE(s.review_count, 0) AS review_count, s.due_at,
      s.last_rating, COALESCE(s.familiar_streak, 0) AS familiar_streak, s.last_reviewed_at, s.stability, s.memory_difficulty
    FROM knowledge_items k
    LEFT JOIN topics t ON t.id = k.topic_id
    LEFT JOIN knowledge_review_states s ON s.knowledge_id = k.id
    WHERE ${tx.owner("k")} AND k.archived_at IS NULL ${topic} AND (s.due_at IS NULL OR s.due_at <= ${tx.now})
    ORDER BY CASE WHEN s.due_at IS NULL THEN 1 ELSE 0 END, s.due_at, k.created_at, k.id
    LIMIT ${size}`;
  const config = await loadSchedulerConfig(tx);
  return rows.map((r) => {
    const state: ReviewState | null = r.isNew
      ? null
      : {
          lastRating: r.lastRating,
          familiarStreak: r.familiarStreak,
          reviewCount: r.reviewCount,
          lastReviewedAt: r.lastReviewedAt,
          dueAt: r.dueAt,
          stability: r.stability,
          memoryDifficulty: r.memoryDifficulty,
        };
    const preview = (rating: Rating) => applyRating(state, rating, tx.now, config).intervalSeconds;
    return {
      id: r.id,
      title: r.title,
      summary: r.summary,
      bodyMd: r.bodyMd,
      topicName: r.topicName,
      isNew: r.isNew,
      stateVersion: r.stateVersion,
      reviewCount: r.reviewCount,
      dueAt: r.dueAt,
      previews: { again: preview("again"), hard: preview("hard"), good: preview("good") },
    };
  });
}

export type CardRatingResult = { nextDueAt: Date; stateVersion: number; replayed: boolean };

/** One rating, atomically and idempotently (same request id → same result, nothing written twice). */
export async function rateKnowledgeCard(
  tx: Tx,
  ownerId: string,
  input: { knowledgeId: string; rating: Rating; requestId: string; expectedStateVersion: number },
): Promise<CardRatingResult> {
  const [prior] = await tx<{ nextDueAt: Date; knowledgeId: string }[]>`
    SELECT next_due_at, knowledge_id FROM knowledge_review_logs WHERE ${tx.owner()} AND request_id = ${input.requestId}`;
  if (prior) {
    if (prior.knowledgeId !== input.knowledgeId) throw new ActionFailure("CONFLICT", "请求标识重复，请刷新页面。");
    const [s] = await tx<{ version: number }[]>`
      SELECT version FROM knowledge_review_states WHERE ${tx.owner()} AND knowledge_id = ${input.knowledgeId}`;
    return { nextDueAt: prior.nextDueAt, stateVersion: s?.version ?? 0, replayed: true };
  }
  const [k] = await tx<{ archivedAt: Date | null }[]>`
    SELECT archived_at FROM knowledge_items WHERE ${tx.owner()} AND id = ${input.knowledgeId}${tx.forShare()}`;
  if (!k) throw new ActionFailure("NOT_FOUND", "知识点不存在。");
  if (k.archivedAt) throw new ActionFailure("CONFLICT", "这条知识点已归档，不再复习。", { reason: "UNAVAILABLE" });
  const [current] = await tx<(ReviewState & { version: number })[]>`
    SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty, version
    FROM knowledge_review_states WHERE ${tx.owner()} AND knowledge_id = ${input.knowledgeId}${tx.forUpdate()}`;
  if ((current?.version ?? 0) !== input.expectedStateVersion) {
    throw new ActionFailure("CONFLICT", "这张卡片的进度已在别处更新，刷新后再继续。", { reason: "STATE_VERSION" });
  }
  const next = applyRating(current ?? null, input.rating, tx.now, await loadSchedulerConfig(tx));
  const [state] = await tx<{ version: number }[]>`
    INSERT INTO knowledge_review_states (knowledge_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at,
      due_at, stability, memory_difficulty, version, updated_at)
    VALUES (${input.knowledgeId}, ${ownerId}, ${input.rating}, ${next.state.familiarStreak}, ${next.state.reviewCount}, ${tx.now},
      ${next.state.dueAt}, ${next.state.stability ?? null}, ${next.state.memoryDifficulty ?? null}, 1, ${tx.now})
    ON CONFLICT (knowledge_id) DO UPDATE SET
      last_rating = EXCLUDED.last_rating, familiar_streak = EXCLUDED.familiar_streak, review_count = EXCLUDED.review_count,
      last_reviewed_at = EXCLUDED.last_reviewed_at, due_at = EXCLUDED.due_at, stability = EXCLUDED.stability,
      memory_difficulty = EXCLUDED.memory_difficulty, version = knowledge_review_states.version + 1, updated_at = EXCLUDED.updated_at
    RETURNING version`;
  await tx`
    INSERT INTO knowledge_review_logs (owner_id, knowledge_id, rating, reviewed_at, next_due_at, interval_seconds, was_new,
      algorithm_version, request_id)
    VALUES (${ownerId}, ${input.knowledgeId}, ${input.rating}, ${tx.now}, ${next.state.dueAt}, ${next.intervalSeconds}, ${next.wasNew},
      ${next.algorithmVersion}, ${input.requestId})`;
  await tx`UPDATE knowledge_items SET last_viewed_at = ${tx.now} WHERE ${tx.owner()} AND id = ${input.knowledgeId}`;
  await bumpActivity(tx, ownerId);
  return { nextDueAt: next.state.dueAt!, stateVersion: state.version, replayed: false };
}

export type QuickItem = { id: string; title: string; summary: string; excerpt: string; topicName: string | null; starred: boolean };

/**
 * "3-minute" quick read: a handful of items worth a glance — starred and due cards first,
 * then the least recently viewed. Reading never writes a rating.
 */
export async function quickReviewItems(tx: Tx, count = 6): Promise<QuickItem[]> {
  const rows = await tx<(Omit<QuickItem, "excerpt" | "starred"> & { bodyMd: string; starredAt: Date | null })[]>`
    SELECT k.id, k.title, k.summary, substr(k.body_md, 1, 1200) AS body_md, t.name AS topic_name, k.starred_at
    FROM knowledge_items k
    LEFT JOIN topics t ON t.id = k.topic_id
    LEFT JOIN knowledge_review_states s ON s.knowledge_id = k.id
    WHERE ${tx.owner("k")} AND k.archived_at IS NULL
    ORDER BY
      CASE WHEN s.due_at <= ${tx.now} THEN 0 WHEN k.starred_at IS NOT NULL THEN 1 ELSE 2 END,
      k.last_viewed_at ASC NULLS FIRST, k.created_at, k.id
    LIMIT ${count}`;
  return rows.map(({ bodyMd, starredAt, ...r }) => ({ ...r, starred: !!starredAt, excerpt: excerptOf(bodyMd) }));
}

/** The first section of a body (up to the second heading), trimmed to a short read. */
export function excerptOf(md: string) {
  const lines = md.split("\n");
  const out: string[] = [];
  let headings = 0;
  for (const line of lines) {
    if (/^#{1,3}\s/.test(line) && ++headings > 1 && out.join("").trim()) break;
    out.push(line);
    if (out.join("\n").length > 700) break;
  }
  return out.join("\n").trim();
}

/** Marks an item as worth a card review now (an explicit choice; no rating is written). */
export async function queueKnowledgeCard(tx: Tx, ownerId: string, knowledgeId: string) {
  const [k] = await tx`SELECT 1 FROM knowledge_items WHERE ${tx.owner()} AND id = ${knowledgeId} AND archived_at IS NULL`;
  if (!k) throw new ActionFailure("NOT_FOUND", "知识点不存在。");
  await tx`
    UPDATE knowledge_review_states SET due_at = ${tx.now}, version = version + 1, updated_at = ${tx.now}
    WHERE ${tx.owner()} AND knowledge_id = ${knowledgeId} AND (due_at IS NULL OR due_at > ${tx.now})`;
}
