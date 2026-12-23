import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import type { Rating } from "@/lib/review/scheduler";
import { LIMITS } from "@/lib/validation/limits";
import type { Difficulty, QuestionData } from "@/lib/validation/schemas";
import { ensureTags, ensureTopic, inTopicTree, type Tag } from "@/features/taxonomy/service";
import type { LabelColor } from "@/lib/taxonomy";
import { matchSnippet, searchPlan, type MatchSnippet, type SearchPlan } from "@/lib/search";
import { planSearch } from "@/features/search/synonyms";
import { mdToPlain } from "@/lib/plain-text";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";
import { searchPage } from "@/lib/search-page";
import type { QuestionFilters } from "./filters";
import type { CodingCase } from "@/lib/coding-task";
import { currentQuestion, keepRevision } from "@/features/revisions/service";
import { moveToTrash, releaseExternalIds } from "@/features/trash/service";

/** JSON column value, or SQL NULL. */
export const jsonOrNull = (tx: Tx, v: unknown) => (v === null || v === undefined ? null : tx.json(v));

export type QuestionListItem = {
  id: string;
  type: QuestionType;
  prompt: string;
  difficulty: Difficulty;
  topicId: string | null;
  topicName: string | null;
  topicColor: LabelColor | null;
  tags: Tag[];
  lastRating: Rating | null;
  dueAt: Date | null;
  updatedAt: Date;
  archivedAt: Date | null;
  starredAt: Date | null;
  /** While searching: where a term was found when the prompt shown does not contain it. */
  match?: MatchSnippet | null;
};

export type LinkedKnowledge = { id: string; title: string; summary: string; archived: boolean };

export type QuestionDetail = {
  title?: string;
  /** Author-only tests; never include in practice or active-exam payloads. */
  judgeCases?: CodingCase[];
  id: string;
  type: QuestionType;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  personalAnswerMd: string;
  pitfallsMd: string;
  difficulty: Difficulty;
  topicId: string | null;
  topicName: string | null;
  topicColor: LabelColor | null;
  externalId: string | null;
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
  knowledge: LinkedKnowledge[];
  review: {
    lastRating: Rating | null;
    familiarStreak: number;
    reviewCount: number;
    lastReviewedAt: Date | null;
    dueAt: Date | null;
    version: number;
  } | null;
};

export type ReviewHistoryEntry =
  | { kind: "rating"; id: string; at: Date; rating: Rating; nextDueAt: Date; wasNew: boolean }
  | { kind: "reset"; id: string; at: Date };

const FIELD_WEIGHTS = [
  ["q.title", 4],
  ["q.prompt", 3],
  ["q.key_points_md", 2],
  ["q.answer_md", 1],
] as const;

/** A term matches when it occurs in the prompt, key points or answer. */
function termMatch(tx: Tx, term: string) {
  return tx`(${tx.join(FIELD_WEIGHTS.map(([col]) => tx.contains(col, term)), " OR ")})`;
}

/**
 * WHERE clause for the question filters (shared by the list and by filtered practice).
 * Search requires every term or a synonym of it (`partial` relaxes this to any, for the fallback);
 * `plan` is the query with the account's synonyms (see planSearch).
 */
export function questionWhere(tx: Tx, f: Omit<QuestionFilters, "page" | "sort">, { partial = false, plan }: { partial?: boolean; plan?: SearchPlan } = {}) {
  const conds = [tx.owner("q"), f.status === "archived" ? tx`(q.archived_at IS NOT NULL AND q.deleted_at IS NULL)` : tx`q.archived_at IS NULL`];
  if (f.q) {
    const each = (list: string[], sep: string) => tx.join(list.map((t) => termMatch(tx, t)), sep);
    const p = plan ?? searchPlan(f.q);
    conds.push(
      partial
        ? tx`(${each(p.marks, " OR ")})`
        : tx.join(p.groups.map((g) => (g.alts.length ? tx`((${each(g.typed, " AND ")}) OR ${each(g.alts, " OR ")})` : each(g.typed, " AND "))), " AND "),
    );
  }
  if (f.starred) conds.push(tx`q.starred_at IS NOT NULL`);
  if (f.plan) conds.push(inTopicTree(tx, "q.topic_id", tx`SELECT topic_id FROM study_plan_topics WHERE ${tx.owner()} AND plan_id = ${f.plan}`));
  if (f.types?.length) conds.push(tx`q.type IN ${tx.in(f.types)}`);
  if (f.wrong) conds.push(tx`EXISTS (SELECT 1 FROM wrong_book w WHERE w.question_id = q.id AND w.resolved_at IS NULL)`);
  if (f.knowledge) conds.push(tx`EXISTS (SELECT 1 FROM question_knowledge qk WHERE qk.question_id = q.id AND qk.knowledge_id = ${f.knowledge})`);
  // Several values in one filter: a question matching any of them qualifies.
  if (f.topic?.length) {
    const ids = f.topic.filter((t) => t !== "none");
    const any = [...(f.topic.includes("none") ? [tx`q.topic_id IS NULL`] : []), ...(ids.length ? [inTopicTree(tx, "q.topic_id", ids)] : [])];
    conds.push(tx`(${tx.join(any, " OR ")})`);
  }
  if (f.tag?.length) conds.push(tx`EXISTS (SELECT 1 FROM question_tags qt WHERE qt.question_id = q.id AND qt.tag_id IN ${tx.in(f.tag)})`);
  if (f.mastery?.length) {
    const any = f.mastery.map((m) =>
      m === "new" ? tx`(rs.question_id IS NULL OR rs.due_at IS NULL)` : m === "due" ? tx`rs.due_at <= ${tx.now}` : tx`(rs.last_rating = ${m} AND rs.due_at IS NOT NULL)`,
    );
    conds.push(tx`(${tx.join(any, " OR ")})`);
  }
  return tx.join(conds, " AND ");
}

export type QuestionList = {
  items: QuestionListItem[];
  total: number;
  /** Search keywords as typed. */
  terms: string[];
  /** What to highlight: the keywords and their synonyms. */
  marks: string[];
  /** Synonyms the search also looked for. */
  synonyms: string[];
  /** No question contained every keyword; these match some of them, best first. */
  partial: boolean;
};

export async function listQuestions(tx: Tx, f: QuestionFilters): Promise<QuestionList> {
  const plan = f.q ? await planSearch(tx, f.q) : null;
  if (plan) {
    const { terms, marks, synonyms } = plan;
    const found = await searchPage<Omit<QuestionListItem, "tags">>(tx, {
      plan, fields: FIELD_WEIGHTS,
      select: tx`q.id, q.type, substr(COALESCE(NULLIF(q.title,''),q.prompt), 1, 280) AS prompt, q.difficulty, q.topic_id, t.name AS topic_name, t.color AS topic_color,
        q.updated_at, q.created_at, q.archived_at, q.starred_at, rs.last_rating, rs.due_at`,
      from: tx`questions q LEFT JOIN topics t ON t.id = q.topic_id LEFT JOIN review_states rs ON rs.question_id = q.id`,
      where: questionWhere(tx, { ...f, q: undefined }),
      bonus: terms.length > 1 ? tx`CASE WHEN ${tx.contains("q.prompt", f.q!)} THEN 4 ELSE 0 END` : undefined,
      order: tx.raw(f.sort === "relevance" ? "search_score DESC, h.updated_at DESC, h.id"
        : f.sort === "due" ? "h.due_at ASC NULLS LAST, h.created_at ASC, h.id"
        : f.sort === "created" ? "h.created_at DESC, h.id" : "h.updated_at DESC, h.id"),
      page: f.page, pageSize: f.size ?? LIMITS.pageSize,
    });
    return { ...found, terms, marks, synonyms, items: await attachMatches(tx, await attachTags(tx, found.items), marks) };
  }
  const [{ total }] = await tx<{ total: number }[]>`
      SELECT count(*) AS total FROM questions q
      LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${questionWhere(tx, f)}`;
  const run = async () => {
    const where = questionWhere(tx, f);
    const order =
      f.sort === "due"
          ? tx`rs.due_at ASC NULLS LAST, q.created_at ASC`
          : f.sort === "created"
            ? tx`q.created_at DESC`
            : tx`q.updated_at DESC`;
    return tx<Omit<QuestionListItem, "tags">[]>`
      SELECT q.id, q.type, substr(COALESCE(NULLIF(q.title,''),q.prompt), 1, 280) AS prompt, q.difficulty, q.topic_id, t.name AS topic_name, t.color AS topic_color,
        q.updated_at, q.archived_at, q.starred_at, rs.last_rating, rs.due_at
      FROM questions q
      LEFT JOIN topics t ON t.id = q.topic_id
      LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${where}
      ORDER BY ${order}, q.id
      LIMIT ${f.size ?? LIMITS.pageSize} OFFSET ${(f.page - 1) * (f.size ?? LIMITS.pageSize)}`;
  };
  const rows = total ? await run() : [];
  return { items: await attachTags(tx, rows), total, terms: [], marks: [], synonyms: [], partial: false };
}

/** Search hits outside the prompt shown (in the full prompt, key points or answer), for this page only. */
async function attachMatches(tx: Tx, rows: QuestionListItem[], terms: string[]): Promise<QuestionListItem[]> {
  if (!rows.length) return rows;
  const texts = await tx<{ id: string; prompt: string; keyPointsMd: string | null; answerMd: string | null }[]>`
    SELECT id, prompt, key_points_md, answer_md FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(rows.map((r) => r.id))}`;
  const byId = new Map(texts.map((t) => [t.id, t]));
  return rows.map((row) => {
    const t = byId.get(row.id);
    if (!t) return row;
    const fields = [
      { label: "题干", text: mdToPlain(t.prompt, 4000) },
      { label: "要点", text: mdToPlain(t.keyPointsMd ?? "", 4000) },
      { label: "答案", text: mdToPlain(t.answerMd ?? "", 4000) },
    ];
    return { ...row, match: matchSnippet(row.prompt, fields, terms) };
  });
}

/** 只加载当前页的标签，搜索命中计算不涉及标签的全量关联。 */
async function attachTags(tx: Tx, rows: Omit<QuestionListItem, "tags">[]): Promise<QuestionListItem[]> {
  const tagRows = rows.length
    ? await tx<(Tag & { questionId: string })[]>`
        SELECT qt.question_id, tg.id, tg.name, tg.color FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id
        WHERE ${tx.owner("qt")} AND qt.question_id IN ${tx.in(rows.map((r) => r.id))}
        ORDER BY lower(tg.name)`
    : [];
  const tagsByQuestion = new Map<string, Tag[]>();
  for (const { questionId, ...tag } of tagRows) {
    tagsByQuestion.set(questionId, [...(tagsByQuestion.get(questionId) ?? []), tag]);
  }
  return rows.map((r) => ({ ...r, tags: tagsByQuestion.get(r.id) ?? [] }));
}

export async function getQuestion(tx: Tx, id: string): Promise<QuestionDetail | null> {
  const [q] = await tx<Omit<QuestionDetail, "tags" | "knowledge" | "review">[]>`
    SELECT q.id, q.title, q.judge_cases, q.type, q.options, q.answer_key, q.prompt, q.key_points_md, q.answer_md, q.personal_answer_md, q.pitfalls_md, q.difficulty,
      q.topic_id, t.name AS topic_name, t.color AS topic_color, q.external_id, q.source_url, q.source_note, q.archived_at, q.deleted_at, q.starred_at,
      q.created_at, q.updated_at, q.version
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND q.id = ${id}`;
  if (!q) return null;
  const [tags, knowledge, review] = await Promise.all([
    tx<Tag[]>`
      SELECT tg.id, tg.name, tg.color FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id
      WHERE ${tx.owner("qt")} AND qt.question_id = ${id} ORDER BY lower(tg.name)`,
    tx<LinkedKnowledge[]>`
      SELECT k.id, k.title, k.summary, (k.archived_at IS NOT NULL) AS archived
      FROM question_knowledge qk JOIN knowledge_items k ON k.id = qk.knowledge_id
      WHERE ${tx.owner("qk")} AND qk.question_id = ${id} AND k.deleted_at IS NULL ORDER BY qk.created_at`,
    tx<NonNullable<QuestionDetail["review"]>[]>`
      SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at, version
      FROM review_states WHERE ${tx.owner()} AND question_id = ${id}`,
  ]);
  return { ...q, tags, knowledge, review: review[0] ?? null };
}

export async function getReviewHistory(tx: Tx, questionId: string, limit = 30): Promise<ReviewHistoryEntry[]> {
  return tx<ReviewHistoryEntry[]>`
    SELECT * FROM (
      SELECT 'rating' AS kind, id, reviewed_at AS at, rating, next_due_at, was_new
      FROM review_logs WHERE ${tx.owner()} AND question_id = ${questionId}
      UNION ALL
      SELECT 'reset' AS kind, id, reset_at AS at, NULL, NULL, NULL
      FROM review_reset_events WHERE ${tx.owner()} AND question_id = ${questionId}
    ) h ORDER BY at DESC LIMIT ${limit}`;
}

async function replaceTags(tx: Tx, ownerId: string, questionId: string, names: string[]) {
  await tx`DELETE FROM question_tags WHERE ${tx.owner()} AND question_id = ${questionId}`;
  const tagIds = await ensureTags(tx, ownerId, names);
  if (tagIds.length) {
    await tx`INSERT INTO question_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, questionId, tagId })))}`;
  }
}

async function replaceKnowledgeLinks(tx: Tx, ownerId: string, questionId: string, knowledgeIds: string[]) {
  // Links to deleted items are not shown in the form, and are kept in case those are put back.
  await tx`DELETE FROM question_knowledge WHERE ${tx.owner()} AND question_id = ${questionId}
    AND knowledge_id NOT IN (SELECT id FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NOT NULL)`;
  const unique = [...new Set(knowledgeIds)];
  if (unique.length) {
    await tx`
      INSERT INTO question_knowledge ${tx.values(unique.map((knowledgeId) => ({ ownerId, questionId, knowledgeId })))}`;
  }
}

export async function createQuestion(tx: Tx, ownerId: string, data: QuestionData): Promise<{ id: string }> {
  const topicId = await ensureTopic(tx, ownerId, data.topic);
  await releaseExternalIds(tx, [data.externalId]);
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO questions (title, judge_cases, owner_id, topic_id, external_id, type, options, answer_key, prompt, key_points_md, answer_md,
      personal_answer_md, pitfalls_md, difficulty, source_url, source_note, created_at, updated_at)
    VALUES (${data.title ?? ""}, ${tx.json(data.type === "coding" ? data.judgeCases ?? [] : [])}, ${ownerId}, ${topicId}, ${data.externalId}, ${data.type}, ${jsonOrNull(tx, data.options)}, ${jsonOrNull(tx, data.answerKey)},
      ${data.prompt}, ${data.keyPointsMd}, ${data.answerMd},
      ${data.personalAnswerMd}, ${data.pitfallsMd}, ${data.difficulty}, ${data.sourceUrl}, ${data.sourceNote}, ${tx.now}, ${tx.now})
    RETURNING id`;
  await replaceTags(tx, ownerId, row.id, data.tags);
  await replaceKnowledgeLinks(tx, ownerId, row.id, data.knowledgeIds);
  return row;
}

/** Version-conditioned update. On a stale version nothing is written and the server copy is returned. */
export async function updateQuestion(
  tx: Tx,
  ownerId: string,
  id: string,
  expectedVersion: number,
  data: QuestionData,
  { keepRevision: force = false }: { keepRevision?: boolean } = {},
): Promise<{ version: number; answerChanged: boolean }> {
  const [current] = await tx<{ version: number; answerMd: string; keyPointsMd: string; answerKey: unknown }[]>`
    SELECT version, answer_md, key_points_md, answer_key FROM questions WHERE ${tx.owner()} AND id = ${id}${tx.forUpdate()}`;
  if (!current) throw new ActionFailure("NOT_FOUND", "题目不存在或已被删除。");
  if (current.version !== expectedVersion) {
    throw new ActionFailure("CONFLICT", "这道题已在其他地方更新。你的修改仍保留在本机草稿中。", {
      server: await getQuestion(tx, id),
    });
  }
  const before = await currentQuestion(tx, id);
  const topicId = await ensureTopic(tx, ownerId, data.topic);
  if (before) {
    await keepRevision(
      tx,
      "question",
      ownerId,
      id,
      before,
      {
        title: data.title ?? "", type: data.type, prompt: data.prompt, options: data.options, answerKey: data.answerKey, keyPointsMd: data.keyPointsMd,
        answerMd: data.answerMd, personalAnswerMd: data.personalAnswerMd, pitfallsMd: data.pitfallsMd, difficulty: data.difficulty,
        sourceUrl: data.sourceUrl, sourceNote: data.sourceNote, topic: data.topic, tags: data.tags,
      },
      { force },
    );
  }
  await releaseExternalIds(tx, [data.externalId]);
  const [row] = await tx<{ version: number }[]>`
    UPDATE questions SET
      title = ${data.title ?? ""}, judge_cases = ${tx.json(data.type === "coding" ? data.judgeCases ?? [] : [])},
      topic_id = ${topicId}, external_id = ${data.externalId}, type = ${data.type},
      options = ${jsonOrNull(tx, data.options)}, answer_key = ${jsonOrNull(tx, data.answerKey)}, prompt = ${data.prompt},
      key_points_md = ${data.keyPointsMd}, answer_md = ${data.answerMd},
      personal_answer_md = ${data.personalAnswerMd}, pitfalls_md = ${data.pitfallsMd},
      difficulty = ${data.difficulty}, source_url = ${data.sourceUrl}, source_note = ${data.sourceNote},
      updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${id}
    RETURNING version`;
  await replaceTags(tx, ownerId, id, data.tags);
  await replaceKnowledgeLinks(tx, ownerId, id, data.knowledgeIds);
  return {
    version: row.version,
    answerChanged:
      current.answerMd !== data.answerMd ||
      current.keyPointsMd !== data.keyPointsMd ||
      JSON.stringify(current.answerKey ?? null) !== JSON.stringify(data.answerKey ?? null),
  };
}

export async function savePersonalAnswer(tx: Tx, id: string, expectedVersion: number, text: string) {
  const before = await currentQuestion(tx, id);
  if (before && before.version === expectedVersion) {
    await keepRevision(tx, "question", tx.userId, id, before, { ...before.snapshot, personalAnswerMd: text });
  }
  const [row] = await tx<{ version: number }[]>`
    UPDATE questions SET personal_answer_md = ${text}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${id} AND version = ${expectedVersion}
    RETURNING version`;
  if (!row) {
    const [exists] = await tx`SELECT 1 FROM questions WHERE ${tx.owner()} AND id = ${id}`;
    if (!exists) throw new ActionFailure("NOT_FOUND", "题目不存在。");
    throw new ActionFailure("CONFLICT", "题目已在其他地方更新，请刷新后再保存我的回答。回答已保留在本机草稿中。");
  }
  return row;
}

export async function setArchived(tx: Tx, id: string, archived: boolean) {
  const res = archived
    ? await tx`UPDATE questions SET archived_at = ${tx.now}, updated_at = ${tx.now}, version = version + 1
        WHERE ${tx.owner()} AND id = ${id} AND archived_at IS NULL`
    : await tx`UPDATE questions SET archived_at = NULL, updated_at = ${tx.now}, version = version + 1
        WHERE ${tx.owner()} AND id = ${id} AND archived_at IS NOT NULL AND deleted_at IS NULL`;
  if (res.count === 0) {
    const [exists] = await tx`SELECT 1 FROM questions WHERE ${tx.owner()} AND id = ${id}`;
    if (!exists) throw new ActionFailure("NOT_FOUND", "题目不存在。");
  }
  if (archived) {
    // Archived questions leave open practice sessions without producing a rating.
    await tx`
      UPDATE practice_session_items SET status = 'unavailable', updated_at = ${tx.now}
      WHERE ${tx.owner()} AND question_id = ${id} AND status = 'pending'
        AND session_id IN (SELECT id FROM practice_sessions WHERE ${tx.owner()} AND status IN ('active', 'paused'))`;
  }
}

/** Returns the question to "new"; history is kept and a reset event is recorded. */
export async function resetProgress(tx: Tx, ownerId: string, questionId: string): Promise<boolean> {
  const [state] = await tx<
    { lastRating: string | null; familiarStreak: number; reviewCount: number; lastReviewedAt: Date | null; dueAt: Date | null }[]
  >`
    SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at
    FROM review_states WHERE ${tx.owner()} AND question_id = ${questionId}${tx.forUpdate()}`;
  if (!state || state.dueAt === null) return false;
  await tx`
    INSERT INTO review_reset_events (owner_id, question_id, reset_at, previous_state)
    VALUES (${ownerId}, ${questionId}, ${tx.now}, ${tx.json(JSON.parse(JSON.stringify(state)))})`;
  await tx`
    UPDATE review_states SET last_rating = NULL, familiar_streak = 0, review_count = 0,
      last_reviewed_at = NULL, due_at = NULL, stability = NULL, memory_difficulty = NULL,
      version = version + 1, updated_at = ${tx.now}
    WHERE ${tx.owner()} AND question_id = ${questionId}`;
  return true;
}

export async function searchQuestionsForPicker(tx: Tx, q: string, excludeArchived = true) {
  return tx<{ id: string; prompt: string; topicName: string | null }[]>`
    SELECT q.id, substr(COALESCE(NULLIF(q.title,''),q.prompt), 1, 160) AS prompt, t.name AS topic_name
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND (${tx.contains("q.prompt", q.trim())} OR ${tx.contains("q.title", q.trim())}) ${excludeArchived ? tx`AND q.archived_at IS NULL` : tx``}
    ORDER BY q.updated_at DESC LIMIT 12`;
}

/** Favorites do not change the content version (so they never conflict with edits). */
export async function setQuestionStarred(tx: Tx, id: string, starred: boolean) {
  const res = await tx`UPDATE questions SET starred_at = ${starred ? tx.now : null} WHERE ${tx.owner()} AND id = ${id}`;
  if (res.count === 0) throw new ActionFailure("NOT_FOUND", "题目不存在。");
}

export type BulkOp =
  | { op: "archive" | "unarchive" | "star" | "unstar" | "delete" }
  | { op: "topic"; topic: string }
  | { op: "addTags"; tags: string[] }
  | { op: "removeTags"; tags: string[] };

/** One change applied to many of the account's questions (question list selection). */
export async function bulkUpdateQuestions(tx: Tx, ownerId: string, ids: string[], change: BulkOp): Promise<number> {
  const rows = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(ids)} AND deleted_at IS NULL${tx.forUpdate()}`;
  const mine = rows.map((r) => r.id);
  if (!mine.length) return 0;
  const touch = tx`updated_at = ${tx.now}, version = version + 1`;
  switch (change.op) {
    case "delete":
      return moveToTrash(tx, "question", mine);
    case "archive":
      return (await tx`UPDATE questions SET archived_at = ${tx.now}, ${touch} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND archived_at IS NULL`).count;
    case "unarchive":
      return (await tx`UPDATE questions SET archived_at = NULL, ${touch} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND archived_at IS NOT NULL`).count;
    case "star":
      return (await tx`UPDATE questions SET starred_at = ${tx.now} WHERE ${tx.owner()} AND id IN ${tx.in(mine)} AND starred_at IS NULL`).count;
    case "unstar":
      return (await tx`UPDATE questions SET starred_at = NULL WHERE ${tx.owner()} AND id IN ${tx.in(mine)}`).count;
    case "topic": {
      const topicId = await ensureTopic(tx, ownerId, change.topic);
      return (await tx`UPDATE questions SET topic_id = ${topicId}, ${touch} WHERE ${tx.owner()} AND id IN ${tx.in(mine)}`).count;
    }
    case "addTags": {
      const tagIds = await ensureTags(tx, ownerId, change.tags);
      if (!tagIds.length) return 0;
      await tx`INSERT INTO question_tags ${tx.values(mine.flatMap((questionId) => tagIds.map((tagId) => ({ ownerId, questionId, tagId }))))} ON CONFLICT DO NOTHING`;
      return mine.length;
    }
    case "removeTags": {
      const tagRows = await tx<{ id: string }[]>`SELECT id FROM tags WHERE ${tx.owner()} AND lower(name) IN ${tx.in(change.tags.map((t) => t.toLowerCase()))}`;
      if (!tagRows.length) return 0;
      await tx`DELETE FROM question_tags WHERE ${tx.owner()} AND question_id IN ${tx.in(mine)} AND tag_id IN ${tx.in(tagRows.map((t) => t.id))}`;
      return mine.length;
    }
  }
}
