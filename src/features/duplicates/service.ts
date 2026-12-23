import "server-only";
import { ActionFailure } from "@/lib/action";
import type { Tx } from "@/lib/db";
import { mdToPlain } from "@/lib/plain-text";
import type { ChoiceOption, QuestionType } from "@/lib/question-types";
import type { LabelColor } from "@/lib/taxonomy";
import { LIMITS } from "@/lib/validation/limits";
import { currentQuestion, keepRevision } from "@/features/revisions/service";
import { moveToTrash } from "@/features/trash/service";
import { pairKey, similarGroups } from "./similarity";

export const LEVELS = { strict: 0.75, loose: 0.55 } as const;
export type Level = keyof typeof LEVELS;
/** Groups listed at once. */
export const GROUPS_SHOWN = 20;
export const MERGE_MAX = 12;

const json = <T>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type DuplicateItem = {
  id: string;
  prompt: string;
  type: QuestionType;
  difficulty: "easy" | "medium" | "hard";
  options: ChoiceOption[] | null;
  answer: string;
  topicName: string | null;
  topicColor: LabelColor | null;
  starred: boolean;
  archived: boolean;
  fromBank: boolean;
  createdAt: Date;
  reviewCount: number;
  lastReviewedAt: Date | null;
  wrongCount: number;
  hasNote: boolean;
};
export type DuplicateGroup = { score: number | null; items: DuplicateItem[]; /** The one with the most to keep. */ suggested: string };

async function itemsOf(tx: Tx, ids: string[]): Promise<Map<string, DuplicateItem>> {
  if (!ids.length) return new Map();
  type Row = Omit<DuplicateItem, "answer" | "options" | "starred" | "archived" | "fromBank" | "hasNote"> & {
    options: unknown; answerMd: string; keyPointsMd: string; starredAt: Date | null; archivedAt: Date | null; bank: string | null; note: string | null;
  };
  const rows = await tx<Row[]>`
    SELECT q.id, q.prompt, q.type, q.difficulty, q.options, q.answer_md, q.key_points_md, t.name AS topic_name, t.color AS topic_color,
      q.starred_at, q.archived_at, q.origin_bank_question_id AS bank, q.created_at, rs.review_count, rs.last_reviewed_at, w.wrong_count, n.question_id AS note
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id LEFT JOIN review_states rs ON rs.question_id = q.id
      LEFT JOIN wrong_book w ON w.question_id = q.id LEFT JOIN question_notes n ON n.question_id = q.id
    WHERE ${tx.owner("q")} AND q.id IN ${tx.in(ids)} AND q.deleted_at IS NULL`;
  return new Map(
    rows.map(({ answerMd, keyPointsMd, starredAt, archivedAt, bank, note, options, ...r }) => [
      r.id,
      {
        ...r,
        options: json<ChoiceOption[]>(options),
        answer: mdToPlain(answerMd || keyPointsMd, 260),
        starred: Boolean(starredAt),
        archived: Boolean(archivedAt),
        fromBank: Boolean(bank),
        reviewCount: Number(r.reviewCount ?? 0),
        wrongCount: Number(r.wrongCount ?? 0),
        hasNote: Boolean(note),
      },
    ]),
  );
}

/** The one with the most to keep comes first. */
function asGroup(items: DuplicateItem[], score: number | null): DuplicateGroup {
  const [best] = [...items].sort((a, b) => b.reviewCount - a.reviewCount || Number(b.fromBank) - Number(a.fromBank) || b.answer.length - a.answer.length || +new Date(a.createdAt) - +new Date(b.createdAt));
  return { score, suggested: best.id, items: [best, ...items.filter((i) => i !== best)] };
}

/** Groups of the account's questions in use that read alike, the closest first. */
export async function findDuplicates(tx: Tx, level: Level): Promise<{ groups: DuplicateGroup[]; total: number; checked: number }> {
  const rows = await tx<{ id: string; title: string | null; prompt: string; type: QuestionType; options: unknown; answerKey: unknown }[]>`
    SELECT id, title, substr(prompt, 1, 2000) AS prompt, type, options, CASE WHEN type = 'output' THEN answer_key END AS answer_key
    FROM questions WHERE ${tx.owner()} AND archived_at IS NULL ORDER BY created_at, id`;
  const distinct = await tx<{ a: string; b: string }[]>`SELECT question_a AS a, question_b AS b FROM distinct_questions WHERE ${tx.owner()}`;
  const groups = similarGroups(
    rows.map((r) => ({
      id: r.id,
      // "下列说法正确的是" says nothing without its options, nor "输出什么" without its code.
      text: [r.title, mdToPlain(r.prompt, 1200), ...(json<ChoiceOption[]>(r.options) ?? []).map((o) => mdToPlain(o.md, 400)), json<{ code?: string }>(r.answerKey)?.code?.slice(0, 1200)].filter(Boolean).join("\n"),
    })),
    LEVELS[level],
    new Set(distinct.map((d) => pairKey(d.a, d.b))),
  );
  const shown = groups.slice(0, GROUPS_SHOWN);
  const items = await itemsOf(tx, shown.flatMap((g) => g.ids));
  return {
    checked: rows.length,
    total: groups.length,
    groups: shown.map((g) => asGroup(g.ids.flatMap((id) => items.get(id) ?? []), g.score)),
  };
}

/** The questions picked by hand (question list), as one group; null when fewer than two are left. */
export async function duplicateGroup(tx: Tx, ids: string[]): Promise<DuplicateGroup | null> {
  const found = await itemsOf(tx, ids.slice(0, MERGE_MAX));
  const items = ids.flatMap((id) => found.get(id) ?? []);
  return items.length < 2 ? null : asGroup(items, null);
}

/** Remembers that these questions are different, each from every other (or `one` from the rest). */
export async function markDistinct(tx: Tx, ownerId: string, ids: string[], one?: string) {
  const mine = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(ids)}`;
  const list = mine.map((r) => r.id).sort();
  const pairs = list.flatMap((a, i) => list.slice(i + 1).map((b) => ({ ownerId, questionA: a, questionB: b, createdAt: tx.now }))).filter((p) => !one || p.questionA === one || p.questionB === one);
  if (pairs.length) await tx`INSERT INTO distinct_questions ${tx.values(pairs)} ON CONFLICT DO NOTHING`;
}

type State = { lastRating: string | null; familiarStreak: number; reviewCount: number; lastReviewedAt: Date | null; dueAt: Date | null; stability: number | null; memoryDifficulty: number | null; version: number };
type Wrong = { wrongCount: number; correctStreak: number; lastSource: string; addedAt: Date; lastWrongAt: Date; resolvedAt: Date | null };
const time = (d: Date | null) => (d ? new Date(d).getTime() : 0);

/**
 * Merges questions into one: `keep` takes over the learning records (reviews, 错题, notes, code runs,
 * past papers), tags, linked knowledge and favourite of the others, and whatever it has left empty
 * is filled from them. The others then go to the trash.
 */
export async function mergeQuestions(tx: Tx, ownerId: string, keepId: string, otherIds: string[]): Promise<{ merged: number }> {
  const others = [...new Set(otherIds)].filter((id) => id !== keepId);
  if (!others.length) throw new ActionFailure("VALIDATION", "请至少选择另一道要合并的题目。");
  type Row = {
    id: string; type: QuestionType; options: unknown; answerKey: unknown; judgeCases: unknown; topicId: string | null; keyPointsMd: string; answerMd: string; personalAnswerMd: string;
    pitfallsMd: string; sourceUrl: string | null; sourceNote: string | null; starredAt: Date | null; archivedAt: Date | null;
  };
  const rows = await tx<Row[]>`
    SELECT id, type, options, answer_key, judge_cases, topic_id, key_points_md, answer_md, personal_answer_md, pitfalls_md, source_url, source_note, starred_at, archived_at
    FROM questions WHERE ${tx.owner()} AND id IN ${tx.in([keepId, ...others])} AND deleted_at IS NULL ORDER BY id${tx.forUpdate()}`;
  const keep = rows.find((r) => r.id === keepId);
  const rest = others.map((id) => rows.find((r) => r.id === id));
  if (!keep || rest.some((r) => !r)) throw new ActionFailure("NOT_FOUND", "有题目已经被删除，请刷新后重试。");

  const before = await currentQuestion(tx, keepId);
  const shape = (r: Row) => `${r.type} ${JSON.stringify(json(r.options))}`;
  const notes: string[] = [];
  const next = { ...keep };
  for (const o of rest as Row[]) {
    for (const k of ["keyPointsMd", "answerMd", "pitfallsMd", "personalAnswerMd"] as const) if (!next[k].trim()) next[k] = o[k];
    // What the learner wrote is not dropped for being second: it joins the note.
    if (o.personalAnswerMd.trim() && o.personalAnswerMd.trim() !== next.personalAnswerMd.trim()) notes.push(`**合并自另一题的「我的回答」**\n\n${o.personalAnswerMd.trim()}`);
    next.topicId ??= o.topicId;
    if (!next.sourceUrl && !next.sourceNote) [next.sourceUrl, next.sourceNote] = [o.sourceUrl, o.sourceNote];
    next.starredAt ??= o.starredAt;
    if (next.type === "coding" && o.type === "coding" && !json<unknown[]>(next.judgeCases)?.length) next.judgeCases = o.judgeCases;
    // In use if any of them was.
    if (!o.archivedAt) next.archivedAt = null;
    await moveRecords(tx, keepId, o.id, shape(o) === shape(keep));
  }
  await mergeNotes(tx, ownerId, keepId, others, notes);
  await mergeLinks(tx, ownerId, keepId, others);

  await tx`UPDATE questions SET topic_id = ${next.topicId}, key_points_md = ${next.keyPointsMd}, answer_md = ${next.answerMd}, personal_answer_md = ${next.personalAnswerMd},
      pitfalls_md = ${next.pitfallsMd}, source_url = ${next.sourceUrl}, source_note = ${next.sourceNote}, starred_at = ${next.starredAt}, archived_at = ${next.archivedAt},
      judge_cases = ${tx.json(json(next.judgeCases) ?? [])}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${keepId}`;
  const after = await currentQuestion(tx, keepId);
  if (before && after) await keepRevision(tx, "question", ownerId, keepId, before, after.snapshot, { force: true });
  return { merged: await moveToTrash(tx, "question", others) };
}

async function moveRecords(tx: Tx, to: string, from: string, sameShape: boolean) {
  // Reviews: all of them count; the schedule is that of the question reviewed last.
  for (const table of ["review_logs", "review_reset_events", "code_submissions", "interview_answers"]) {
    await tx`UPDATE ${tx.raw(table)} SET question_id = ${to} WHERE ${tx.owner()} AND question_id = ${from}`;
  }
  await tx`UPDATE ai_drafts SET source_question_id = ${to} WHERE ${tx.owner()} AND source_question_id = ${from}`;
  const state = async (id: string) =>
    (await tx<State[]>`SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty, version FROM review_states WHERE ${tx.owner()} AND question_id = ${id}`)[0];
  const [a, b] = [await state(to), await state(from)];
  if (b && !a) await tx`UPDATE review_states SET question_id = ${to}, version = version + 1, updated_at = ${tx.now} WHERE ${tx.owner()} AND question_id = ${from}`;
  else if (a && b) {
    const s = time(b.lastReviewedAt) > time(a.lastReviewedAt) ? b : a;
    await tx`UPDATE review_states SET last_rating = ${s.lastRating}, familiar_streak = ${s.familiarStreak}, review_count = ${Number(a.reviewCount) + Number(b.reviewCount)},
        last_reviewed_at = ${s.lastReviewedAt}, due_at = ${s.dueAt}, stability = ${s.stability}, memory_difficulty = ${s.memoryDifficulty},
        version = ${Math.max(Number(a.version), Number(b.version)) + 1}, updated_at = ${tx.now}
      WHERE ${tx.owner()} AND question_id = ${to}`;
    await tx`DELETE FROM review_states WHERE ${tx.owner()} AND question_id = ${from}`;
  }

  const wrong = async (id: string) =>
    (await tx<Wrong[]>`SELECT wrong_count, correct_streak, last_source, added_at, last_wrong_at, resolved_at FROM wrong_book WHERE ${tx.owner()} AND question_id = ${id}`)[0];
  const [x, y] = [await wrong(to), await wrong(from)];
  if (y && !x) await tx`UPDATE wrong_book SET question_id = ${to} WHERE ${tx.owner()} AND question_id = ${from}`;
  else if (x && y) {
    const last = time(y.lastWrongAt) > time(x.lastWrongAt) ? y : x;
    // Still to be worked on if either was.
    const resolved = x.resolvedAt && y.resolvedAt ? (time(y.resolvedAt) > time(x.resolvedAt) ? y.resolvedAt : x.resolvedAt) : null;
    await tx`UPDATE wrong_book SET wrong_count = ${Number(x.wrongCount) + Number(y.wrongCount)}, correct_streak = ${Math.min(Number(x.correctStreak), Number(y.correctStreak))},
        last_source = ${last.lastSource}, added_at = ${time(y.addedAt) < time(x.addedAt) ? y.addedAt : x.addedAt}, last_wrong_at = ${last.lastWrongAt}, resolved_at = ${resolved}
      WHERE ${tx.owner()} AND question_id = ${to}`;
    await tx`DELETE FROM wrong_book WHERE ${tx.owner()} AND question_id = ${from}`;
  }

  // Answers in past practice and exams refer to the options shown then: they follow only when the
  // two questions have the same ones, and a paper holds a question once.
  if (!sameShape) return;
  for (const [table, paper] of [["practice_session_items", "session_id"], ["exam_items", "exam_id"]]) {
    const items = await tx<{ id: string; paper: string; questionId: string }[]>`
      SELECT id, ${tx.raw(paper)} AS paper, question_id FROM ${tx.raw(table)} WHERE ${tx.owner()} AND question_id IN ${tx.in([to, from])}`;
    const has = new Set(items.filter((i) => i.questionId === to).map((i) => i.paper));
    const movable = items.filter((i) => i.questionId === from && !has.has(i.paper)).map((i) => i.id);
    for (let i = 0; i < movable.length; i += 500) {
      await tx`UPDATE ${tx.raw(table)} SET question_id = ${to} WHERE ${tx.owner()} AND id IN ${tx.in(movable.slice(i, i + 500))}`;
    }
  }
}

async function mergeNotes(tx: Tx, ownerId: string, keepId: string, others: string[], extra: string[]) {
  const rows = await tx<{ questionId: string; bodyMd: string }[]>`SELECT question_id, body_md FROM question_notes WHERE ${tx.owner()} AND question_id IN ${tx.in([keepId, ...others])}`;
  const own = rows.find((r) => r.questionId === keepId)?.bodyMd ?? "";
  const added = [...others.flatMap((id) => rows.find((r) => r.questionId === id)?.bodyMd ?? []), ...extra].filter((t) => t.trim() && t.trim() !== own.trim());
  if (!added.length) return;
  const body = [own, ...added].filter((t) => t.trim()).join("\n\n---\n\n");
  if (body.length > LIMITS.noteMax) throw new ActionFailure("VALIDATION", `合并后的笔记超过 ${LIMITS.noteMax.toLocaleString()} 字，请先精简其中一道题的笔记或「我的回答」。`);
  await tx`INSERT INTO question_notes (owner_id, question_id, body_md, created_at, updated_at) VALUES (${ownerId}, ${keepId}, ${body}, ${tx.now}, ${tx.now})
    ON CONFLICT (question_id) DO UPDATE SET body_md = ${body}, updated_at = ${tx.now}`;
}

/** Tags and linked knowledge of all of them, the kept question's first, up to what one item may have. */
async function mergeLinks(tx: Tx, ownerId: string, keepId: string, others: string[]) {
  const ids = [keepId, ...others];
  const tags = await tx<{ questionId: string; id: string }[]>`SELECT question_id, tag_id AS id FROM question_tags WHERE ${tx.owner()} AND question_id IN ${tx.in(ids)}`;
  const notes = await tx<{ questionId: string; id: string }[]>`SELECT question_id, knowledge_id AS id FROM question_knowledge WHERE ${tx.owner()} AND question_id IN ${tx.in(ids)}`;
  const missing = (rows: { questionId: string; id: string }[], max: number) => {
    const own = new Set(rows.filter((r) => r.questionId === keepId).map((r) => r.id));
    return [...new Set(rows.map((r) => r.id).filter((id) => !own.has(id)))].slice(0, Math.max(0, max - own.size));
  };
  const newTags = missing(tags, LIMITS.tagsPerItem);
  const newNotes = missing(notes, LIMITS.linksPerItem);
  if (newTags.length) await tx`INSERT INTO question_tags ${tx.values(newTags.map((tagId) => ({ ownerId, questionId: keepId, tagId })))} ON CONFLICT DO NOTHING`;
  if (newNotes.length) await tx`INSERT INTO question_knowledge ${tx.values(newNotes.map((knowledgeId) => ({ ownerId, questionId: keepId, knowledgeId, createdAt: tx.now })))} ON CONFLICT DO NOTHING`;
}
