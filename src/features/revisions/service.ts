import "server-only";
import { randomUUID } from "node:crypto";
import type { Tx } from "@/lib/db";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";

/**
 * Earlier versions of questions and knowledge items. A revision is the content as it was before
 * an edit replaced it. Edits made within SESSION_MS of the previous change belong to one editing
 * session: only the state before the session is kept, so autosaves do not bury the history.
 * Restoring is an ordinary versioned edit (and so keeps the version it replaces).
 */
export const SESSION_MS = 10 * 60_000;
export const KEEP = 50;

export type QuestionSnapshot = {
  title: string;
  type: QuestionType;
  prompt: string;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  keyPointsMd: string;
  answerMd: string;
  personalAnswerMd: string;
  pitfallsMd: string;
  difficulty: string;
  sourceUrl: string | null;
  sourceNote: string | null;
  topicId: string | null;
  topic: string;
  tags: string[];
};

export type KnowledgeSnapshot = {
  title: string;
  summary: string;
  bodyMd: string;
  sourceUrl: string | null;
  sourceNote: string | null;
  topicId: string | null;
  topic: string;
  tags: string[];
};

export type RevisionKind = "question" | "knowledge";
export type Revision<S> = { id: string; version: number; createdAt: Date; snapshot: S };
type Current<S> = { version: number; updatedAt: Date; snapshot: S };

const sortTags = (tags: string[]) => [...tags].sort((a, b) => a.localeCompare(b, "zh-CN"));

/** What a comparison looks at: the content, not where the topic row happens to be. */
function comparable(s: QuestionSnapshot | KnowledgeSnapshot) {
  const { topicId: _id, ...rest } = s;
  return JSON.stringify({ ...rest, topic: rest.topic.trim().toLowerCase(), tags: sortTags(rest.tags.map((t) => t.toLowerCase())) });
}

export async function currentQuestion(tx: Tx, id: string): Promise<Current<QuestionSnapshot> | null> {
  const [q] = await tx<(Omit<QuestionSnapshot, "tags" | "topic"> & { topicName: string | null; version: number; updatedAt: Date })[]>`
    SELECT q.title, q.type, q.prompt, q.options, q.answer_key, q.key_points_md, q.answer_md, q.personal_answer_md, q.pitfalls_md,
      q.difficulty, q.source_url, q.source_note, q.topic_id, t.name AS topic_name, q.version, q.updated_at
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND q.id = ${id}`;
  if (!q) return null;
  const tags = await tx<{ name: string }[]>`
    SELECT tg.name FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id WHERE ${tx.owner("qt")} AND qt.question_id = ${id}`;
  const { topicName, version, updatedAt, ...rest } = q;
  return {
    version,
    updatedAt: new Date(updatedAt),
    snapshot: { ...rest, title: rest.title ?? "", topic: topicName ?? "", tags: sortTags(tags.map((t) => t.name)) },
  };
}

export async function currentKnowledge(tx: Tx, id: string): Promise<Current<KnowledgeSnapshot> | null> {
  const [k] = await tx<(Omit<KnowledgeSnapshot, "tags" | "topic"> & { topicName: string | null; version: number; updatedAt: Date })[]>`
    SELECT k.title, k.summary, k.body_md, k.source_url, k.source_note, k.topic_id, t.name AS topic_name, k.version, k.updated_at
    FROM knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id
    WHERE ${tx.owner("k")} AND k.id = ${id}`;
  if (!k) return null;
  const tags = await tx<{ name: string }[]>`
    SELECT tg.name FROM knowledge_tags kt JOIN tags tg ON tg.id = kt.tag_id WHERE ${tx.owner("kt")} AND kt.knowledge_id = ${id}`;
  const { topicName, version, updatedAt, ...rest } = k;
  return { version, updatedAt: new Date(updatedAt), snapshot: { ...rest, topic: topicName ?? "", tags: sortTags(tags.map((t) => t.name)) } };
}

/**
 * Keeps `before` as a revision when the edit changes the content and does not continue an
 * editing session (`force`: always, e.g. before a restore). Trims the item to KEEP revisions.
 */
export async function keepRevision<S extends QuestionSnapshot | KnowledgeSnapshot>(
  tx: Tx,
  kind: RevisionKind,
  ownerId: string,
  itemId: string,
  before: Current<S>,
  after: Omit<S, "topicId"> & { topicId?: string | null },
  { force = false }: { force?: boolean } = {},
) {
  if (comparable(before.snapshot) === comparable({ ...after, topicId: null } as S)) return false;
  if (!force && tx.now.getTime() - before.updatedAt.getTime() < SESSION_MS) return false;
  const snapshot = tx.json(before.snapshot);
  if (kind === "question") {
    await tx`INSERT INTO question_revisions (id, owner_id, question_id, version, snapshot, created_at)
      VALUES (${randomUUID()}, ${ownerId}, ${itemId}, ${before.version}, ${snapshot}, ${tx.now})`;
    const stale = await tx<{ id: string }[]>`
      SELECT id FROM question_revisions WHERE ${tx.owner()} AND question_id = ${itemId} ORDER BY created_at DESC, version DESC LIMIT 1000 OFFSET ${KEEP}`;
    if (stale.length) await tx`DELETE FROM question_revisions WHERE ${tx.owner()} AND id IN ${tx.in(stale.map((r) => r.id))}`;
  } else {
    await tx`INSERT INTO knowledge_revisions (id, owner_id, knowledge_id, version, snapshot, created_at)
      VALUES (${randomUUID()}, ${ownerId}, ${itemId}, ${before.version}, ${snapshot}, ${tx.now})`;
    const stale = await tx<{ id: string }[]>`
      SELECT id FROM knowledge_revisions WHERE ${tx.owner()} AND knowledge_id = ${itemId} ORDER BY created_at DESC, version DESC LIMIT 1000 OFFSET ${KEEP}`;
    if (stale.length) await tx`DELETE FROM knowledge_revisions WHERE ${tx.owner()} AND id IN ${tx.in(stale.map((r) => r.id))}`;
  }
  return true;
}

const parse = <S>(r: { id: string; version: number; createdAt: Date; snapshot: unknown }): Revision<S> => ({
  id: r.id,
  version: Number(r.version),
  createdAt: new Date(r.createdAt),
  snapshot: (typeof r.snapshot === "string" ? JSON.parse(r.snapshot) : r.snapshot) as S,
});

/** Newest first. */
export async function listRevisions(tx: Tx, kind: "question", itemId: string): Promise<Revision<QuestionSnapshot>[]>;
export async function listRevisions(tx: Tx, kind: "knowledge", itemId: string): Promise<Revision<KnowledgeSnapshot>[]>;
export async function listRevisions(tx: Tx, kind: RevisionKind, itemId: string) {
  const rows =
    kind === "question"
      ? await tx<{ id: string; version: number; createdAt: Date; snapshot: unknown }[]>`
          SELECT id, version, created_at, snapshot FROM question_revisions WHERE ${tx.owner()} AND question_id = ${itemId}
          ORDER BY created_at DESC, version DESC LIMIT ${KEEP}`
      : await tx<{ id: string; version: number; createdAt: Date; snapshot: unknown }[]>`
          SELECT id, version, created_at, snapshot FROM knowledge_revisions WHERE ${tx.owner()} AND knowledge_id = ${itemId}
          ORDER BY created_at DESC, version DESC LIMIT ${KEEP}`;
  return rows.map(parse);
}

export async function countRevisions(tx: Tx, kind: RevisionKind, itemId: string) {
  const [{ n }] =
    kind === "question"
      ? await tx<{ n: number }[]>`SELECT count(*) AS n FROM question_revisions WHERE ${tx.owner()} AND question_id = ${itemId}`
      : await tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_revisions WHERE ${tx.owner()} AND knowledge_id = ${itemId}`;
  return Number(n);
}

/** The topic name to restore: the topic's current name when it still exists (renamed since), else the old name. */
export async function topicForRestore(tx: Tx, snapshot: { topicId: string | null; topic: string }) {
  if (!snapshot.topicId) return snapshot.topic;
  const [row] = await tx<{ name: string }[]>`SELECT name FROM topics WHERE ${tx.owner()} AND id = ${snapshot.topicId}`;
  return row?.name ?? snapshot.topic;
}
