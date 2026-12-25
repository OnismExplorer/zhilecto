import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { LIMITS } from "@/lib/validation/limits";
import { matchSnippet, type MatchSnippet } from "@/lib/search";
import { planSearch } from "@/features/search/synonyms";
import { clozeKey } from "@/lib/cloze";
import { mdToPlain } from "@/lib/plain-text";
import type { BlankKey } from "@/lib/question-types";
import { searchPage } from "@/lib/search-page";
import type { KnowledgeData } from "@/lib/validation/schemas";
import { ensureTags, ensureTopic, inTopicTree, type Tag } from "@/features/taxonomy/service";
import type { LabelColor } from "@/lib/taxonomy";
import { currentKnowledge, keepRevision } from "@/features/revisions/service";

export type KnowledgeFilters = { q?: string; topic?: string; tag?: string; status: "active" | "archived"; page: number; size?: number; starred?: "1" };

export type KnowledgeListItem = {
  id: string;
  title: string;
  summary: string;
  topicId: string | null;
  topicName: string | null;
  topicColor: LabelColor | null;
  questionCount: number;
  updatedAt: Date;
  starredAt: Date | null;
  /** While searching: where a term was found when the title and summary do not show it. */
  match?: MatchSnippet | null;
};

export type LinkedQuestion = { id: string; prompt: string; archived: boolean };

export type KnowledgeDetail = {
  id: string;
  title: string;
  summary: string;
  bodyMd: string;
  topicId: string | null;
  topicName: string | null;
  topicColor: LabelColor | null;
  sourceUrl: string | null;
  sourceNote: string | null;
  archivedAt: Date | null;
  /** In the trash (src/features/trash). */
  deletedAt: Date | null;
  starredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  tags: Tag[];
  questions: LinkedQuestion[];
};

const FIELD_WEIGHTS = [
  ["k.title", 3],
  ["k.summary", 2],
  ["k.body_md", 1],
] as const;

/** Search hits in the body (not shown in the list), for this page only. */
async function attachMatches(tx: Tx, rows: KnowledgeListItem[], terms: string[]): Promise<KnowledgeListItem[]> {
  if (!rows.length) return rows;
  const bodies = await tx<{ id: string; bodyMd: string | null }[]>`
    SELECT id, body_md FROM knowledge_items WHERE ${tx.owner()} AND id IN ${tx.in(rows.map((r) => r.id))}`;
  const byId = new Map(bodies.map((b) => [b.id, b.bodyMd ?? ""]));
  return rows.map((row) => ({ ...row, match: matchSnippet(`${row.title} ${row.summary}`, [{ label: "正文", text: mdToPlain(byId.get(row.id) ?? "", 4000) }], terms) }));
}

export async function listKnowledge(tx: Tx, f: KnowledgeFilters) {
  const plan = f.q ? await planSearch(tx, f.q) : null;
  const where = () => {
    const conds = [tx.owner("k"), f.status === "archived" ? tx`(k.archived_at IS NOT NULL AND k.deleted_at IS NULL)` : tx`k.archived_at IS NULL`];
    if (f.starred) conds.push(tx`k.starred_at IS NOT NULL`);
    if (f.topic === "none") conds.push(tx`k.topic_id IS NULL`);
    else if (f.topic) conds.push(inTopicTree(tx, "k.topic_id", [f.topic]));
    if (f.tag) conds.push(tx`k.id IN (SELECT knowledge_id FROM knowledge_tags WHERE ${tx.owner()} AND tag_id = ${f.tag})`);
    return tx.join(conds, " AND ");
  };
  if (plan) {
    const { terms, marks, synonyms } = plan;
    const found = await searchPage<KnowledgeListItem>(tx, {
      plan, fields: FIELD_WEIGHTS,
      select: tx`k.id, k.title, substr(k.summary, 1, 300) AS summary, k.topic_id, t.name AS topic_name, t.color AS topic_color,
        k.updated_at, k.starred_at, (SELECT count(*) FROM question_knowledge qk WHERE qk.knowledge_id = k.id) AS question_count`,
      from: tx`knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id`,
      where: where(),
      order: tx`search_score DESC, h.updated_at DESC, h.id`,
      page: f.page, pageSize: f.size ?? LIMITS.pageSize,
    });
    return { ...found, terms, marks, synonyms, items: await attachMatches(tx, found.items, marks) };
  }
  const [{ total }] = await tx<{ total: number }[]>`SELECT count(*) AS total FROM knowledge_items k WHERE ${where()}`;
  const run = () => {
    return tx<KnowledgeListItem[]>`
      SELECT k.id, k.title, substr(k.summary, 1, 300) AS summary, k.topic_id, t.name AS topic_name, t.color AS topic_color, k.updated_at, k.starred_at,
        (SELECT count(*) FROM question_knowledge qk WHERE qk.knowledge_id = k.id) AS question_count
      FROM knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id
      WHERE ${where()}
      ORDER BY k.updated_at DESC, k.id
      LIMIT ${f.size ?? LIMITS.pageSize} OFFSET ${(f.page - 1) * (f.size ?? LIMITS.pageSize)}`;
  };
  const rows = total ? await run() : [];
  return { items: rows, total, terms: [] as string[], marks: [] as string[], synonyms: [] as string[], partial: false };
}

export async function getKnowledge(tx: Tx, id: string): Promise<KnowledgeDetail | null> {
  const [k] = await tx<Omit<KnowledgeDetail, "tags" | "questions">[]>`
    SELECT k.id, k.title, k.summary, k.body_md, k.topic_id, t.name AS topic_name, t.color AS topic_color, k.source_url, k.source_note,
      k.archived_at, k.deleted_at, k.starred_at, k.created_at, k.updated_at, k.version
    FROM knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id
    WHERE ${tx.owner("k")} AND k.id = ${id}`;
  if (!k) return null;
  const [tags, questions] = await Promise.all([
    tx<Tag[]>`
      SELECT tg.id, tg.name, tg.color FROM knowledge_tags kt JOIN tags tg ON tg.id = kt.tag_id
      WHERE ${tx.owner("kt")} AND kt.knowledge_id = ${id} ORDER BY lower(tg.name)`,
    tx<LinkedQuestion[]>`
      SELECT q.id, substr(q.prompt, 1, 200) AS prompt, (q.archived_at IS NOT NULL) AS archived
      FROM question_knowledge qk JOIN questions q ON q.id = qk.question_id
      WHERE ${tx.owner("qk")} AND qk.knowledge_id = ${id} AND q.deleted_at IS NULL ORDER BY qk.created_at`,
  ]);
  return { ...k, tags, questions };
}

/** Sentences of a knowledge item that already are fill-ins (划线出题), as the page finds them again. */
export async function clozeMarks(tx: Tx, id: string): Promise<string[]> {
  const rows = await tx<{ prompt: string; answerKey: BlankKey }[]>`
    SELECT q.prompt, q.answer_key FROM question_knowledge qk JOIN questions q ON q.id = qk.question_id
    WHERE ${tx.owner("qk")} AND qk.knowledge_id = ${id} AND q.type = 'blank' AND q.deleted_at IS NULL LIMIT 300`;
  return [...new Set(rows.map((r) => clozeKey(r.prompt, r.answerKey?.blanks ?? [])))].filter(Boolean);
}

export async function markKnowledgeViewed(tx: Tx, id: string) {
  await tx`UPDATE knowledge_items SET last_viewed_at = ${tx.now} WHERE ${tx.owner()} AND id = ${id}`;
}

async function replaceTags(tx: Tx, ownerId: string, knowledgeId: string, names: string[]) {
  await tx`DELETE FROM knowledge_tags WHERE ${tx.owner()} AND knowledge_id = ${knowledgeId}`;
  const tagIds = await ensureTags(tx, ownerId, names);
  if (tagIds.length) {
    await tx`INSERT INTO knowledge_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, knowledgeId, tagId })))}`;
  }
}

async function replaceQuestionLinks(tx: Tx, ownerId: string, knowledgeId: string, questionIds: string[]) {
  // Links to deleted questions are not shown in the form, and are kept in case those are put back.
  await tx`DELETE FROM question_knowledge WHERE ${tx.owner()} AND knowledge_id = ${knowledgeId}
    AND question_id NOT IN (SELECT id FROM questions WHERE ${tx.owner()} AND deleted_at IS NOT NULL)`;
  const unique = [...new Set(questionIds)];
  if (unique.length) {
    await tx`INSERT INTO question_knowledge ${tx.values(unique.map((questionId) => ({ ownerId, questionId, knowledgeId })))}`;
  }
}

export async function createKnowledge(tx: Tx, ownerId: string, input: KnowledgeData): Promise<{ id: string }> {
  const data = { ...input, bodyMd: await resolveWikiLinks(tx, input.bodyMd) };
  const topicId = await ensureTopic(tx, ownerId, data.topic);
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO knowledge_items (owner_id, topic_id, title, summary, body_md, source_url, source_note, created_at, updated_at)
    VALUES (${ownerId}, ${topicId}, ${data.title}, ${data.summary}, ${data.bodyMd}, ${data.sourceUrl}, ${data.sourceNote},
      ${tx.now}, ${tx.now})
    RETURNING id`;
  await replaceTags(tx, ownerId, row.id, data.tags);
  await replaceQuestionLinks(tx, ownerId, row.id, data.questionIds);
  return row;
}

export async function updateKnowledge(
  tx: Tx,
  ownerId: string,
  id: string,
  expectedVersion: number,
  input: KnowledgeData,
  { keepRevision: force = false }: { keepRevision?: boolean } = {},
) {
  const data = { ...input, bodyMd: await resolveWikiLinks(tx, input.bodyMd) };
  const [current] = await tx<{ version: number }[]>`
    SELECT version FROM knowledge_items WHERE ${tx.owner()} AND id = ${id}${tx.forUpdate()}`;
  if (!current) throw new ActionFailure("NOT_FOUND", "知识点不存在或已被删除。");
  if (current.version !== expectedVersion) {
    throw new ActionFailure("CONFLICT", "这条知识点已在其他地方更新。你的修改仍保留在本机草稿中。", {
      server: await getKnowledge(tx, id),
    });
  }
  const before = await currentKnowledge(tx, id);
  const topicId = await ensureTopic(tx, ownerId, data.topic);
  if (before) {
    await keepRevision(
      tx,
      "knowledge",
      ownerId,
      id,
      before,
      { title: data.title, summary: data.summary, bodyMd: data.bodyMd, sourceUrl: data.sourceUrl, sourceNote: data.sourceNote, topic: data.topic, tags: data.tags },
      { force },
    );
  }
  const [row] = await tx<{ version: number }[]>`
    UPDATE knowledge_items SET topic_id = ${topicId}, title = ${data.title}, summary = ${data.summary},
      body_md = ${data.bodyMd}, source_url = ${data.sourceUrl}, source_note = ${data.sourceNote},
      updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${id} RETURNING version`;
  await replaceTags(tx, ownerId, id, data.tags);
  await replaceQuestionLinks(tx, ownerId, id, data.questionIds);
  return row;
}

export async function setKnowledgeArchived(tx: Tx, id: string, archived: boolean) {
  const res = archived
    ? await tx`UPDATE knowledge_items SET archived_at = ${tx.now}, updated_at = ${tx.now}, version = version + 1
        WHERE ${tx.owner()} AND id = ${id}`
    : await tx`UPDATE knowledge_items SET archived_at = NULL, updated_at = ${tx.now}, version = version + 1
        WHERE ${tx.owner()} AND id = ${id} AND deleted_at IS NULL`;
  if (res.count === 0) throw new ActionFailure("NOT_FOUND", "知识点不存在。");
}

export async function searchKnowledgeForPicker(tx: Tx, q: string) {
  return tx<{ id: string; title: string; topicName: string | null }[]>`
    SELECT k.id, k.title, t.name AS topic_name
    FROM knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id
    WHERE ${tx.owner("k")} AND k.archived_at IS NULL AND (${tx.contains("k.title", q.trim())} OR ${tx.contains("k.summary", q.trim())})
    ORDER BY k.updated_at DESC LIMIT 12`;
}

/** Knowledge with the same title (case-insensitive), for duplicate hints on import. */
export async function findKnowledgeByTitle(tx: Tx, title: string) {
  return tx<{ id: string; title: string }[]>`
    SELECT id, title FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NULL AND lower(trim(title)) = lower(trim(${title})) LIMIT 5`;
}

export async function setKnowledgeStarred(tx: Tx, id: string, starred: boolean) {
  const res = await tx`UPDATE knowledge_items SET starred_at = ${starred ? tx.now : null} WHERE ${tx.owner()} AND id = ${id}`;
  if (res.count === 0) throw new ActionFailure("NOT_FOUND", "知识点不存在。");
}

/**
 * `[[标题]]` in a note becomes a link to the knowledge item with exactly that title (ignoring
 * case); unknown titles stay as written. Code blocks are left alone.
 */
export async function resolveWikiLinks(tx: Tx, md: string): Promise<string> {
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]*`)/);
  const titles = new Set<string>();
  parts.forEach((p, i) => {
    if (i % 2 === 0) for (const m of p.matchAll(/\[\[([^[\]\n]{1,200})\]\]/g)) titles.add(m[1].trim().toLowerCase());
  });
  if (!titles.size) return md;
  const rows = await tx<{ id: string; key: string; title: string }[]>`
    SELECT id, lower(trim(title)) AS key, title FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NULL AND lower(trim(title)) IN ${tx.in([...titles])}`;
  const byKey = new Map<string, { id: string; title: string }[]>();
  for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  return parts
    .map((p, i) =>
      i % 2 === 1
        ? p
        : p.replace(/\[\[([^[\]\n]{1,200})\]\]/g, (whole, t: string) => {
            const hit = byKey.get(t.trim().toLowerCase());
            return hit?.length === 1 ? `[${t.trim()}](/knowledge/${hit[0].id})` : whole;
          }),
    )
    .join("");
}

/** Knowledge items whose notes link to this one. */
export async function knowledgeBacklinks(tx: Tx, id: string) {
  return tx<{ id: string; title: string; summary: string }[]>`
    SELECT id, title, summary FROM knowledge_items
    WHERE ${tx.owner()} AND id <> ${id} AND archived_at IS NULL AND ${tx.contains("body_md", `/knowledge/${id}`)}
    ORDER BY updated_at DESC LIMIT 50`;
}
