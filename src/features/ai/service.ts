import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { lockAccount } from "@/lib/db/account-lock";
import { ActionFailure } from "@/lib/action";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion } from "@/features/questions/service";
import { ensureTags, ensureTopic } from "@/features/taxonomy/service";
import type { ClassifyPayload, FollowupPayload, SplitPayload } from "./schemas";

export type DraftKind = "split" | "classify" | "followup";
export type Draft = {
  id: string;
  kind: DraftKind;
  status: "pending" | "accepted" | "discarded";
  title: string;
  sourceQuestionId: string | null;
  payload: SplitPayload | ClassifyPayload | FollowupPayload;
  model: string;
  createdAt: Date;
  version: number;
};

export const AI_HOURLY_LIMIT = 30;

/** 调用模型前原子预占；模型失败也计入，不能根据成功草稿数量估算调用量。 */
export async function reserveAiUsage(tx: Tx, kind: "draft" | "grade" = "draft") {
  await lockAccount(tx);
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()} AND created_at > ${new Date(tx.now.getTime() - 3600_000)}`;
  if (n >= AI_HOURLY_LIMIT) throw new ActionFailure("VALIDATION", `每小时最多使用 ${AI_HOURLY_LIMIT} 次 AI 助手，请稍后再试。`);
  await tx`DELETE FROM ai_usage WHERE ${tx.owner()} AND created_at <= ${new Date(tx.now.getTime() - 3600_000)}`;
  await tx`INSERT INTO ai_usage (id, owner_id, kind, created_at) VALUES (${randomUUID()}, ${tx.userId}, ${kind}, ${tx.now})`;
}

export async function createDraft(
  tx: Tx,
  ownerId: string,
  d: { kind: DraftKind; title: string; payload: unknown; model: string; sourceQuestionId?: string | null },
) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO ai_drafts (owner_id, kind, title, source_question_id, payload, model, created_at, updated_at)
    VALUES (${ownerId}, ${d.kind}, ${d.title.slice(0, 200)}, ${d.sourceQuestionId ?? null}, ${tx.json(d.payload)}, ${d.model.slice(0, 100)},
      ${tx.now}, ${tx.now})
    RETURNING id`;
  return row;
}

export async function listDrafts(tx: Tx, status: "pending" | "done" = "pending"): Promise<Draft[]> {
  const filter = status === "pending" ? tx`status = 'pending'` : tx`status <> 'pending'`;
  return tx<Draft[]>`
    SELECT id, kind, status, title, source_question_id, payload, model, created_at, version
    FROM ai_drafts WHERE ${tx.owner()} AND ${filter} ORDER BY created_at DESC LIMIT 50`;
}

async function lockDraft(tx: Tx, id: string, version: number): Promise<Draft> {
  const [d] = await tx<Draft[]>`
    SELECT id, kind, status, title, source_question_id, payload, model, created_at, version
    FROM ai_drafts WHERE ${tx.owner()} AND id = ${id}${tx.forUpdate()}`;
  if (!d) throw new ActionFailure("NOT_FOUND", "草稿不存在。");
  if (d.status !== "pending") throw new ActionFailure("CONFLICT", "这份草稿已经处理过了。");
  if (d.version !== version) throw new ActionFailure("CONFLICT", "草稿已在其他地方修改，请刷新。");
  return d;
}

export async function discardDraft(tx: Tx, id: string, version: number) {
  await lockDraft(tx, id, version);
  await tx`UPDATE ai_drafts SET status = 'discarded', updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
}

/**
 * Confirms a draft with the user's edits: questions are created (split / follow-up) or the chosen
 * topic and tags are applied (classify). The edited payload is validated like any other input.
 */
export async function acceptDraft(tx: Tx, ownerId: string, id: string, version: number, edited: unknown) {
  const d = await lockDraft(tx, id, version);
  let created = 0;
  let updated = 0;
  if (d.kind === "split" || d.kind === "followup") {
    const items = z
      .array(z.object({ include: z.boolean(), data: z.unknown() }))
      .max(50)
      .parse(edited)
      .filter((i) => i.include);
    if (!items.length) throw new ActionFailure("VALIDATION", "请至少保留一道题，或直接丢弃这份草稿。");
    for (const item of items) {
      const data = questionInput.parse(item.data);
      await createQuestion(tx, ownerId, data);
      created++;
    }
  } else {
    const items = z
      .array(z.object({ id: z.uuid(), include: z.boolean(), topic: z.string().trim().max(50), tags: z.array(z.string().trim().min(1).max(30)).max(10) }))
      .max(50)
      .parse(edited)
      .filter((i) => i.include);
    for (const item of items) {
      const [q] = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND id = ${item.id}${tx.forUpdate()}`;
      if (!q) continue;
      const topicId = await ensureTopic(tx, ownerId, item.topic);
      if (topicId) await tx`UPDATE questions SET topic_id = ${topicId}, updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${item.id}`;
      const tagIds = await ensureTags(tx, ownerId, item.tags);
      if (tagIds.length) {
        await tx`INSERT INTO question_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, questionId: item.id, tagId })))} ON CONFLICT DO NOTHING`;
      }
      updated++;
    }
  }
  await tx`UPDATE ai_drafts SET status = 'accepted', updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
  return { created, updated };
}
