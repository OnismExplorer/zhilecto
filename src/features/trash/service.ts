import "server-only";
import { system, withUser, type Tx } from "@/lib/db";
import { mdToPlain } from "@/lib/plain-text";
import { TRASH_DAYS, TRASH_KINDS, type TrashKind } from "@/lib/trash";

/**
 * 回收站. Deleting a question or knowledge item only marks it: it is archived too, which keeps it
 * out of every list, queue and count, and nothing about it is lost for TRASH_DAYS days. Putting it
 * back returns it to where it was (in use, or archived); after that time, or when asked, it is
 * deleted for good together with its learning records (foreign keys cascade).
 */
const table = (tx: Tx, kind: TrashKind) => tx.raw(kind === "question" ? "questions" : "knowledge_items");

export async function moveToTrash(tx: Tx, kind: TrashKind, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  return (
    await tx`UPDATE ${table(tx, kind)} SET deleted_at = ${tx.now}, archived_at = COALESCE(archived_at, ${tx.now}), updated_at = ${tx.now}, version = version + 1
      WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NULL`
  ).count;
}

export async function restoreFromTrash(tx: Tx, kind: TrashKind, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  type Row = { id: string; deletedAt: Date; archivedAt: Date };
  const rows: Row[] = await tx<Row[]>`
    SELECT id, deleted_at, archived_at FROM ${table(tx, kind)} WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NOT NULL${tx.forUpdate()}`;
  const wasArchived = (r: Row) => new Date(r.archivedAt).getTime() !== new Date(r.deletedAt).getTime();
  const set = async (list: Row[], archived: boolean) =>
    list.length
      ? tx`UPDATE ${table(tx, kind)} SET deleted_at = NULL ${archived ? tx`` : tx`, archived_at = NULL`}, updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id IN ${tx.in(list.map((r) => r.id))}`
      : null;
  await set(rows.filter((r) => !wasArchived(r)), false);
  await set(rows.filter(wasArchived), true);
  return rows.length;
}

/** Deletes for good; only what is in the trash. */
export async function purgeTrash(tx: Tx, kind: TrashKind, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  if (kind === "question") {
    // A copy from a subscribed bank must not come back with the next sync.
    const origins = await tx<{ origin: string }[]>`
      SELECT origin_bank_question_id AS origin FROM questions
      WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NOT NULL AND origin_bank_question_id IS NOT NULL`;
    if (origins.length) {
      await tx`INSERT INTO dismissed_bank_questions ${tx.values(origins.map((o) => ({ ownerId: tx.userId, bankQuestionId: o.origin, createdAt: tx.now })))} ON CONFLICT DO NOTHING`;
    }
  }
  return (await tx`DELETE FROM ${table(tx, kind)} WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NOT NULL`).count;
}

const allIds = async (tx: Tx, kind: TrashKind, before?: Date) =>
  (
    await tx<{ id: string }[]>`SELECT id FROM ${table(tx, kind)} WHERE ${tx.owner()} AND deleted_at ${before ? tx`<= ${before}` : tx`IS NOT NULL`}`
  ).map((r) => r.id);

const inChunks = async (ids: string[], run: (part: string[]) => Promise<number>) => {
  let n = 0;
  for (let i = 0; i < ids.length; i += 500) n += await run(ids.slice(i, i + 500));
  return n;
};

/** Empties the trash (both kinds). */
export async function emptyTrash(tx: Tx): Promise<number> {
  let n = 0;
  for (const kind of TRASH_KINDS) n += await inChunks(await allIds(tx, kind), (part) => purgeTrash(tx, kind, part));
  return n;
}

export type TrashItem = { id: string; title: string; topicName: string | null; deletedAt: Date };

export async function trashCounts(tx: Tx): Promise<Record<TrashKind, number>> {
  const [q] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND deleted_at IS NOT NULL`;
  const [k] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NOT NULL`;
  return { question: Number(q.n), knowledge: Number(k.n) };
}

/** Newest first. */
export async function listTrash(tx: Tx, kind: TrashKind, page: number, size: number): Promise<TrashItem[]> {
  const title = kind === "question" ? tx`substr(COALESCE(NULLIF(i.title, ''), i.prompt), 1, 400)` : tx`i.title`;
  const rows = await tx<TrashItem[]>`
    SELECT i.id, ${title} AS title, t.name AS topic_name, i.deleted_at
    FROM ${table(tx, kind)} i LEFT JOIN topics t ON t.id = i.topic_id
    WHERE ${tx.owner("i")} AND i.deleted_at IS NOT NULL
    ORDER BY i.deleted_at DESC, i.id LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return rows.map((r) => ({ ...r, title: kind === "question" ? mdToPlain(r.title, 240) : r.title }));
}

/** A deleted question no longer holds its external id once another one needs it. */
export async function releaseExternalIds(tx: Tx, externalIds: (string | null | undefined)[]) {
  const ids = [...new Set(externalIds.filter((v): v is string => !!v))];
  for (let i = 0; i < ids.length; i += 500) {
    await tx`UPDATE questions SET external_id = NULL WHERE ${tx.owner()} AND deleted_at IS NOT NULL AND external_id IN ${tx.in(ids.slice(i, i + 500))}`;
  }
}

/** One pass of the scheduler: what has been in anyone's trash for TRASH_DAYS days goes for good. */
export async function purgeExpiredTrash(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - TRASH_DAYS * 86400_000);
  let n = 0;
  for (const u of await system()<{ id: string }[]>`SELECT id FROM users ORDER BY id`) {
    n += await withUser(u.id, async (tx) => {
      let gone = 0;
      for (const kind of TRASH_KINDS) gone += await inChunks(await allIds(tx, kind, before), (part) => purgeTrash(tx, kind, part));
      return gone;
    });
  }
  return n;
}
