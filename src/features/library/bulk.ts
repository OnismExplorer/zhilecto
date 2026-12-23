import "server-only";
import type { Tx } from "@/lib/db";
import type { TrashKind } from "@/lib/trash";
import { ensureTags, ensureTopic } from "@/features/taxonomy/service";
import { moveToTrash } from "@/features/trash/service";

export type BulkOp =
  | { op: "archive" | "unarchive" | "star" | "unstar" | "delete" }
  | { op: "topic"; topic: string }
  | { op: "addTags"; tags: string[] }
  | { op: "removeTags"; tags: string[] };

/** One change applied to many of the account's questions or knowledge items (list selection). */
export async function bulkUpdate(tx: Tx, ownerId: string, kind: TrashKind, ids: string[], change: BulkOp): Promise<number> {
  const question = kind === "question";
  const table = () => tx.raw(question ? "questions" : "knowledge_items");
  const rows = await tx<{ id: string }[]>`SELECT id FROM ${table()} WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NULL${tx.forUpdate()}`;
  const mine = rows.map((r) => r.id);
  if (!mine.length) return 0;
  const touch = () => tx`updated_at = ${tx.now}, version = version + 1`;
  switch (change.op) {
    case "delete":
      return moveToTrash(tx, kind, mine);
    case "archive":
      return (await tx`UPDATE ${table()} SET archived_at = ${tx.now}, ${touch()} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND archived_at IS NULL`).count;
    case "unarchive":
      return (await tx`UPDATE ${table()} SET archived_at = NULL, ${touch()} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND archived_at IS NOT NULL`).count;
    // Favorites do not change the content version (so they never conflict with edits).
    case "star":
      return (await tx`UPDATE ${table()} SET starred_at = ${tx.now} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND starred_at IS NULL`).count;
    case "unstar":
      return (await tx`UPDATE ${table()} SET starred_at = NULL WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND starred_at IS NOT NULL`).count;
    case "topic": {
      const topicId = await ensureTopic(tx, ownerId, change.topic);
      return (await tx`UPDATE ${table()} SET topic_id = ${topicId}, ${touch()} WHERE ${tx.owner()} AND id IN ${tx.in(mine)}`).count;
    }
    case "addTags": {
      const tagIds = await ensureTags(tx, ownerId, change.tags);
      if (!tagIds.length) return 0;
      const pairs = mine.flatMap((id) => tagIds.map((tagId) => ({ id, tagId })));
      if (question) await tx`INSERT INTO question_tags ${tx.values(pairs.map((p) => ({ ownerId, questionId: p.id, tagId: p.tagId })))} ON CONFLICT DO NOTHING`;
      else await tx`INSERT INTO knowledge_tags ${tx.values(pairs.map((p) => ({ ownerId, knowledgeId: p.id, tagId: p.tagId })))} ON CONFLICT DO NOTHING`;
      return mine.length;
    }
    case "removeTags": {
      const tags = await tx<{ id: string }[]>`SELECT id FROM tags WHERE ${tx.owner()} AND lower(name) IN ${tx.in(change.tags.map((t) => t.toLowerCase()))}`;
      if (!tags.length) return 0;
      const tagIds = tags.map((t) => t.id);
      if (question) await tx`DELETE FROM question_tags WHERE ${tx.owner()} AND question_id IN ${tx.in(mine)} AND tag_id IN ${tx.in(tagIds)}`;
      else await tx`DELETE FROM knowledge_tags WHERE ${tx.owner()} AND knowledge_id IN ${tx.in(mine)} AND tag_id IN ${tx.in(tagIds)}`;
      return mine.length;
    }
  }
}
