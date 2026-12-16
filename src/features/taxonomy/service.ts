import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import type { QuestionType } from "@/lib/question-types";
import type { Rating } from "@/lib/review/scheduler";
import type { Fragment } from "@/lib/db/sql";
import { TOPIC_DEPTH_MAX, topicSubtreeIds, type LabelColor } from "@/lib/taxonomy";

export type TaxonomyKind = "topic" | "tag";
export type Topic = { id: string; name: string; color: LabelColor | null };
/**
 * Counts are of the topic's own content; `unused`: nothing refers to it at all (archived content,
 * study plans and subtopics included), so cleaning it up loses nothing.
 */
export type TopicWithCounts = Topic & { parentId: string | null; description: string; questionCount: number; knowledgeCount: number; unused: boolean };
export type Tag = { id: string; name: string; color: LabelColor | null };
export type TagWithCounts = Tag & { parentId: null; description: string; questionCount: number; knowledgeCount: number; unused: boolean };
/** What a topic or tag carries besides its name; `parentId` only applies to topics. */
export type TaxonomySettings = { name: string; color: LabelColor | null; description: string; parentId?: string | null };

const TABLE = { topic: "topics", tag: "tags" } as const;
const LABEL = { topic: "专题", tag: "标签" } as const;

/** Returns the id of the topic with this name (case-insensitive), creating it if needed. */
export async function ensureTopic(tx: Tx, ownerId: string, name: string): Promise<string | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO topics (owner_id, name) VALUES (${ownerId}, ${trimmed})
    ON CONFLICT (owner_id, lower(name)) DO UPDATE SET name = topics.name
    RETURNING id`;
  return row.id;
}

export async function ensureTags(tx: Tx, ownerId: string, names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO tags (owner_id, name) VALUES (${ownerId}, ${name})
      ON CONFLICT (owner_id, lower(name)) DO UPDATE SET name = tags.name
      RETURNING id`;
    ids.push(row.id);
  }
  return ids;
}

export async function listTopics(tx: Tx): Promise<TopicWithCounts[]> {
  const rows = await tx<(TopicWithCounts & { unused: boolean | number })[]>`
    SELECT t.id, t.name, t.color, t.description, t.parent_id,
      (SELECT count(*) FROM questions q WHERE q.topic_id = t.id AND q.archived_at IS NULL) AS question_count,
      (SELECT count(*) FROM knowledge_items k WHERE k.topic_id = t.id AND k.archived_at IS NULL) AS knowledge_count,
      (${unusedTopic(tx, "t")}) AS unused
    FROM topics t
    WHERE ${tx.owner("t")}
    ORDER BY t.sort_order, lower(t.name)`;
  return rows.map((r) => ({ ...r, unused: !!r.unused }));
}

export async function listTags(tx: Tx): Promise<TagWithCounts[]> {
  const rows = await tx<(TagWithCounts & { unused: boolean | number })[]>`
    SELECT t.id, t.name, t.color, t.description,
      (SELECT count(*) FROM question_tags qt JOIN questions q ON q.id = qt.question_id WHERE qt.tag_id = t.id AND q.archived_at IS NULL) AS question_count,
      (SELECT count(*) FROM knowledge_tags kt JOIN knowledge_items k ON k.id = kt.knowledge_id WHERE kt.tag_id = t.id AND k.archived_at IS NULL) AS knowledge_count,
      (${unusedTag(tx, "t")}) AS unused
    FROM tags t
    WHERE ${tx.owner("t")}
    ORDER BY lower(t.name)`;
  return rows.map((r) => ({ ...r, parentId: null, unused: !!r.unused }));
}

const unusedTopic = (tx: Tx, t: string) => tx`
  NOT EXISTS (SELECT 1 FROM questions WHERE topic_id = ${tx.raw(t)}.id) AND NOT EXISTS (SELECT 1 FROM knowledge_items WHERE topic_id = ${tx.raw(t)}.id)
  AND NOT EXISTS (SELECT 1 FROM study_plan_topics WHERE topic_id = ${tx.raw(t)}.id) AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = ${tx.raw(t)}.id)`;
const unusedTag = (tx: Tx, t: string) => tx`
  NOT EXISTS (SELECT 1 FROM question_tags WHERE tag_id = ${tx.raw(t)}.id) AND NOT EXISTS (SELECT 1 FROM knowledge_tags WHERE tag_id = ${tx.raw(t)}.id)`;

/**
 * `column IN (…)` for topics and everything nested under them: filtering by a topic includes its
 * subtopics. `roots` is a list of topic ids or a query selecting them.
 */
export function inTopicTree(tx: Tx, column: string, roots: readonly string[] | Fragment): Fragment {
  const seed = Array.isArray(roots) ? tx`SELECT id FROM topics WHERE ${tx.owner()} AND id IN ${tx.in(roots)}` : tx`SELECT id FROM topics WHERE ${tx.owner()} AND id IN (${roots as Fragment})`;
  if (tx.dialect === "mysql") {
    const levels: Fragment[] = [seed];
    let parents: Fragment = seed;
    for (let level = 1; level < TOPIC_DEPTH_MAX; level++) {
      parents = tx`SELECT c.id FROM topics c JOIN (${parents}) p ON c.parent_id = p.id WHERE ${tx.owner("c")}`;
      levels.push(parents);
    }
    return tx`${tx.raw(column)} IN (${tx.join(levels, " UNION ALL ")})`;
  }
  return tx`${tx.raw(column)} IN (WITH RECURSIVE subtree(id) AS (${seed} UNION SELECT c.id FROM topics c JOIN subtree s ON c.parent_id = s.id) SELECT id FROM subtree)`;
}

export type TaxonomyQuestion = { id: string; prompt: string; type: QuestionType; lastRating: Rating | null; dueAt: Date | null };
export type TaxonomyKnowledge = { id: string; title: string; summary: string };
export type TaxonomyDetail = Omit<TopicWithCounts, "unused" | "parentId"> & {
  kind: TaxonomyKind;
  parentId: string | null;
  /** Topics: the parents from the root down, and the direct subtopics. */
  ancestors: Topic[];
  children: (Topic & { questionCount: number })[];
  /** Latest rating of the active questions (null: not practised yet). Topics include their subtopics. */
  mastery: Record<Rating | "new", number>;
  questions: TaxonomyQuestion[];
  knowledge: TaxonomyKnowledge[];
};

/**
 * A topic or tag with its active questions and knowledge (the most recently updated `limit` of
 * each). A topic's content includes its subtopics', as everywhere a topic filters.
 */
export async function getTaxonomyDetail(tx: Tx, kind: TaxonomyKind, id: string, limit = 20): Promise<TaxonomyDetail | null> {
  const [item] = await tx<{ id: string; name: string; color: LabelColor | null; description: string; parentId: string | null }[]>`
    SELECT id, name, color, description, ${kind === "topic" ? tx`parent_id` : tx`NULL AS parent_id`} FROM ${tx.raw(TABLE[kind])} WHERE ${tx.owner()} AND id = ${id}`;
  if (!item) return null;
  const questionScope = kind === "topic" ? inTopicTree(tx, "q.topic_id", [id]) : tx`q.id IN (SELECT question_id FROM question_tags WHERE ${tx.owner()} AND tag_id = ${id})`;
  const knowledgeScope = kind === "topic" ? inTopicTree(tx, "k.topic_id", [id]) : tx`k.id IN (SELECT knowledge_id FROM knowledge_tags WHERE ${tx.owner()} AND tag_id = ${id})`;
  const [mastery, questions, [{ n: knowledgeCount }], knowledge, topics] = await Promise.all([
    tx<{ lastRating: Rating | null; n: number }[]>`
      SELECT rs.last_rating, count(*) AS n FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND ${questionScope} GROUP BY rs.last_rating`,
    tx<TaxonomyQuestion[]>`
      SELECT q.id, substr(COALESCE(NULLIF(q.title, ''), q.prompt), 1, 200) AS prompt, q.type, rs.last_rating, rs.due_at
      FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND ${questionScope}
      ORDER BY q.updated_at DESC, q.id LIMIT ${limit}`,
    tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_items k WHERE ${tx.owner("k")} AND k.archived_at IS NULL AND ${knowledgeScope}`,
    tx<TaxonomyKnowledge[]>`
      SELECT k.id, k.title, substr(k.summary, 1, 200) AS summary FROM knowledge_items k
      WHERE ${tx.owner("k")} AND k.archived_at IS NULL AND ${knowledgeScope}
      ORDER BY k.updated_at DESC, k.id LIMIT ${limit}`,
    kind === "topic" ? listTopics(tx) : Promise.resolve([] as TopicWithCounts[]),
  ]);
  const counts = { again: 0, hard: 0, good: 0, new: 0 };
  for (const m of mastery) counts[m.lastRating ?? "new"] += Number(m.n);
  const byId = new Map(topics.map((t) => [t.id, t]));
  const ancestors: Topic[] = [];
  for (let p = item.parentId ? byId.get(item.parentId) : undefined; p && ancestors.length < 10; p = p.parentId ? byId.get(p.parentId) : undefined) {
    ancestors.unshift({ id: p.id, name: p.name, color: p.color });
  }
  const children = topics
    .filter((t) => t.parentId === id)
    .map((c) => ({ id: c.id, name: c.name, color: c.color, questionCount: topicSubtreeIds(topics, c.id).reduce((n, t) => n + (byId.get(t)?.questionCount ?? 0), 0) }));
  return {
    ...item,
    kind,
    ancestors,
    children,
    mastery: counts,
    questionCount: counts.again + counts.hard + counts.good + counts.new,
    knowledgeCount: Number(knowledgeCount),
    questions,
    knowledge,
  };
}

async function assertNameFree(tx: Tx, kind: TaxonomyKind, name: string, except?: string) {
  const [hit] = await tx<{ id: string }[]>`
    SELECT id FROM ${tx.raw(TABLE[kind])} WHERE ${tx.owner()} AND lower(name) = ${name.trim().toLowerCase()}`;
  if (hit && hit.id !== except) throw new ActionFailure("CONFLICT", `已有同名的${LABEL[kind]}。`, { existingId: hit.id });
}

/**
 * A topic's new parent must exist, must not be the topic itself or one of its subtopics, and the
 * moved subtree must still fit in TOPIC_DEPTH_MAX levels.
 */
async function assertParent(tx: Tx, id: string | null, parentId: string | null | undefined) {
  if (!parentId) return;
  const all = await tx<{ id: string; parentId: string | null }[]>`SELECT id, parent_id FROM topics WHERE ${tx.owner()}`;
  const byId = new Map(all.map((t) => [t.id, t]));
  if (!byId.has(parentId)) throw new ActionFailure("VALIDATION", "上级专题不存在。");
  if (id && topicSubtreeIds(all.map((t) => ({ ...t, name: "" })), id).includes(parentId)) throw new ActionFailure("VALIDATION", "不能把专题放到它自己或它的子专题下面。");
  let depth = 1;
  for (let p = byId.get(parentId); p?.parentId && depth < 20; p = byId.get(p.parentId)) depth++;
  const height = id ? subtreeHeight(all, id) : 1;
  if (depth + height > TOPIC_DEPTH_MAX) throw new ActionFailure("VALIDATION", `专题最多嵌套 ${TOPIC_DEPTH_MAX} 层。`);
}

function subtreeHeight(all: { id: string; parentId: string | null }[], id: string, guard = 0): number {
  if (guard > 20) return 1;
  return 1 + Math.max(0, ...all.filter((t) => t.parentId === id).map((c) => subtreeHeight(all, c.id, guard + 1)));
}

/** Creates a topic or tag with its settings; a name already in use is a conflict. */
export async function createTaxonomy(tx: Tx, ownerId: string, kind: TaxonomyKind, s: TaxonomySettings): Promise<{ id: string }> {
  await assertNameFree(tx, kind, s.name);
  if (kind === "topic") {
    await assertParent(tx, null, s.parentId);
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO topics (owner_id, name, color, description, parent_id)
      VALUES (${ownerId}, ${s.name.trim()}, ${s.color}, ${s.description}, ${s.parentId ?? null})
      RETURNING id`;
    return row;
  }
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO tags (owner_id, name, color, description)
    VALUES (${ownerId}, ${s.name.trim()}, ${s.color}, ${s.description})
    RETURNING id`;
  return row;
}

/**
 * Renames and reconfigures (and, for a topic, moves it under another one). Renaming onto another
 * topic's / tag's name is a conflict (merge instead). Leaving `parentId` out keeps the parent.
 */
export async function updateTaxonomy(tx: Tx, kind: TaxonomyKind, id: string, s: TaxonomySettings) {
  await assertNameFree(tx, kind, s.name, id);
  if (kind === "topic" && s.parentId !== undefined) await assertParent(tx, id, s.parentId);
  const res =
    kind === "topic"
      ? await tx`UPDATE topics SET name = ${s.name.trim()}, color = ${s.color}, description = ${s.description},
          ${s.parentId !== undefined ? tx`parent_id = ${s.parentId},` : tx``} updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id = ${id}`
      : await tx`UPDATE tags SET name = ${s.name.trim()}, color = ${s.color}, description = ${s.description} WHERE ${tx.owner()} AND id = ${id}`;
  if (res.count === 0) throw new ActionFailure("NOT_FOUND", `${LABEL[kind]}不存在。`);
}

/**
 * Deleting a topic only un-classifies its content (FK ON DELETE SET NULL); its subtopics move up
 * to its parent.
 */
export async function deleteTopic(tx: Tx, id: string) {
  const [t] = await tx<{ parentId: string | null }[]>`SELECT parent_id FROM topics WHERE ${tx.owner()} AND id = ${id}${tx.forUpdate()}`;
  if (!t) return;
  await tx`UPDATE topics SET parent_id = ${t.parentId}, updated_at = ${tx.now} WHERE ${tx.owner()} AND parent_id = ${id}`;
  await tx`DELETE FROM topics WHERE ${tx.owner()} AND id = ${id}`;
}

/** Deleting a tag only removes the label from content. */
export async function deleteTag(tx: Tx, id: string) {
  await tx`DELETE FROM tags WHERE ${tx.owner()} AND id = ${id}`;
}

/**
 * Moves everything from one topic into another (questions, knowledge, study plans, subtopics) and
 * removes it. Merging into one of its own subtopics first lifts that subtopic to the source's place.
 */
export async function mergeTopic(tx: Tx, ownerId: string, sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  const found = await tx<{ id: string; parentId: string | null }[]>`SELECT id, parent_id FROM topics WHERE ${tx.owner()} AND id IN ${tx.in([sourceId, targetId])}${tx.forUpdate()}`;
  if (found.length !== 2) throw new ActionFailure("NOT_FOUND", "专题不存在。");
  const all = await tx<{ id: string; parentId: string | null }[]>`SELECT id, parent_id FROM topics WHERE ${tx.owner()}`;
  if (topicSubtreeIds(all.map((t) => ({ ...t, name: "" })), sourceId).includes(targetId)) {
    const source = found.find((t) => t.id === sourceId)!;
    await tx`UPDATE topics SET parent_id = ${source.parentId}, updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${targetId}`;
  }
  await tx`UPDATE topics SET parent_id = ${targetId}, updated_at = ${tx.now} WHERE ${tx.owner()} AND parent_id = ${sourceId} AND id <> ${targetId}`;
  await tx`UPDATE questions SET topic_id = ${targetId}, updated_at = ${tx.now} WHERE ${tx.owner()} AND topic_id = ${sourceId}`;
  await tx`UPDATE knowledge_items SET topic_id = ${targetId}, updated_at = ${tx.now} WHERE ${tx.owner()} AND topic_id = ${sourceId}`;
  await tx`
    INSERT INTO study_plan_topics (owner_id, plan_id, topic_id)
    SELECT ${ownerId}, s.plan_id, ${targetId} FROM study_plan_topics s WHERE ${tx.owner("s")} AND s.topic_id = ${sourceId}
    ON CONFLICT DO NOTHING`;
  await tx`DELETE FROM topics WHERE ${tx.owner()} AND id = ${sourceId}`;
}

/** Re-labels everything tagged with `sourceId` as `targetId`, then removes the source tag. */
export async function mergeTag(tx: Tx, ownerId: string, sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  const found = await tx<{ id: string }[]>`SELECT id FROM tags WHERE ${tx.owner()} AND id IN ${tx.in([sourceId, targetId])}${tx.forUpdate()}`;
  if (found.length !== 2) throw new ActionFailure("NOT_FOUND", "标签不存在。");
  await tx`
    INSERT INTO question_tags (owner_id, question_id, tag_id)
    SELECT ${ownerId}, s.question_id, ${targetId} FROM question_tags s WHERE ${tx.owner("s")} AND s.tag_id = ${sourceId}
    ON CONFLICT DO NOTHING`;
  await tx`
    INSERT INTO knowledge_tags (owner_id, knowledge_id, tag_id)
    SELECT ${ownerId}, s.knowledge_id, ${targetId} FROM knowledge_tags s WHERE ${tx.owner("s")} AND s.tag_id = ${sourceId}
    ON CONFLICT DO NOTHING`;
  await tx`DELETE FROM tags WHERE ${tx.owner()} AND id = ${sourceId}`;
}

export type BulkTaxonomyOp = { op: "delete" } | { op: "color"; color: LabelColor | null } | { op: "merge"; targetId: string } | { op: "parent"; parentId: string | null };

/** One operation on several topics or tags at once (all or nothing). Returns how many changed. */
export async function bulkTaxonomy(tx: Tx, ownerId: string, kind: TaxonomyKind, ids: string[], change: BulkTaxonomyOp): Promise<number> {
  const unique = [...new Set(ids)];
  const found = await tx<{ id: string }[]>`SELECT id FROM ${tx.raw(TABLE[kind])} WHERE ${tx.owner()} AND id IN ${tx.in(unique)}${tx.forUpdate()}`;
  if (found.length !== unique.length) throw new ActionFailure("NOT_FOUND", `有${LABEL[kind]}已不存在，请刷新后重试。`);
  switch (change.op) {
    case "color":
      await tx`UPDATE ${tx.raw(TABLE[kind])} SET color = ${change.color} WHERE ${tx.owner()} AND id IN ${tx.in(unique)}`;
      return unique.length;
    case "delete":
      for (const id of unique) await (kind === "topic" ? deleteTopic(tx, id) : deleteTag(tx, id));
      return unique.length;
    case "merge": {
      const sources = unique.filter((i) => i !== change.targetId);
      for (const id of sources) await (kind === "topic" ? mergeTopic(tx, ownerId, id, change.targetId) : mergeTag(tx, ownerId, id, change.targetId));
      return sources.length;
    }
    case "parent":
      if (kind !== "topic") throw new ActionFailure("VALIDATION", "只有专题可以设置上级。");
      for (const id of unique) {
        await assertParent(tx, id, change.parentId);
        await tx`UPDATE topics SET parent_id = ${change.parentId}, updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
      }
      return unique.length;
  }
}

/** Deletes every topic or tag nothing refers to (see TopicWithCounts.unused). Returns their names. */
export async function deleteUnusedTaxonomy(tx: Tx, kind: TaxonomyKind): Promise<string[]> {
  const names: string[] = [];
  const table = tx.raw(TABLE[kind]);
  const unused = kind === "topic" ? unusedTopic(tx, "x") : unusedTag(tx, "x");
  // A topic whose only subtopics are unused becomes unused once they are gone.
  for (let pass = 0; pass < (kind === "topic" ? TOPIC_DEPTH_MAX : 1); pass++) {
    if (tx.dialect === "mysql") {
      const rows = await tx<{ id: string; name: string }[]>`
        SELECT x.id, x.name FROM ${table} x WHERE ${tx.owner("x")} AND ${unused}${tx.forUpdate()}`;
      if (!rows.length) break;
      await tx`DELETE FROM ${table} WHERE ${tx.owner()} AND id IN ${tx.in(rows.map(({ id }) => id))}`;
      names.push(...rows.map(({ name }) => name));
      continue;
    }
    const rows = await tx<{ name: string }[]>`
      DELETE FROM ${table} WHERE ${tx.owner()} AND id IN (
        SELECT x.id FROM ${table} x WHERE ${tx.owner("x")} AND ${unused})
      RETURNING name`;
    if (!rows.length) break;
    names.push(...rows.map((r) => r.name));
  }
  return names.sort();
}

/** Tags of several questions (ordered by name), keyed by question id. */
export async function questionTags(tx: Tx, questionIds: string[]): Promise<Map<string, Tag[]>> {
  const out = new Map<string, Tag[]>();
  if (!questionIds.length) return out;
  const rows = await tx<(Tag & { questionId: string })[]>`
    SELECT qt.question_id, tg.id, tg.name, tg.color FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id
    WHERE ${tx.owner("qt")} AND qt.question_id IN ${tx.in([...new Set(questionIds)])}
    ORDER BY lower(tg.name)`;
  for (const { questionId, ...tag } of rows) out.set(questionId, [...(out.get(questionId) ?? []), tag]);
  return out;
}
