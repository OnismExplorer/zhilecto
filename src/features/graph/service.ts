import "server-only";
import type { Tx } from "@/lib/db";
import type { QuestionType } from "@/lib/question-types";
import type { Rating } from "@/lib/review/scheduler";
import { mdToPlain } from "@/lib/plain-text";

/**
 * The knowledge graph: topics (专题) contain knowledge items (知识点), which are tested by
 * questions (题目); tags connect across topics, and knowledge items that link to each other in
 * their notes ([title](/knowledge/<id>)) are connected directly, as in Obsidian.
 */

export type GraphNodeKind = "topic" | "knowledge" | "tag" | "question";

export type GraphNode = {
  /** Prefixed id: t:, k:, g: (tag) or q: followed by the row id. */
  id: string;
  kind: GraphNodeKind;
  label: string;
  /** Topic of a knowledge item or question (raw id), for grouping. */
  topicId: string | null;
  /** Questions under a topic / knowledge item, uses of a tag. */
  weight: number;
  summary?: string | null;
  type?: QuestionType;
  rating?: Rating | null;
  wrong?: boolean;
  /** A question whose review is due (its plant starts to fade on the map). */
  due?: boolean;
  /** A topic's colour (palette name or #rrggbb), which tints its territory on the map. */
  color?: string | null;
};

export type GraphLink = { source: string; target: string; kind: "contains" | "tests" | "tagged" | "mentions" };

/**
 * The year's ratings, for replaying how the map grew: days since `start` (local midnight ignored,
 * UTC days), and per rating the question's index among the question nodes and the rating
 * (0 不会, 1 模糊, 2 熟悉). Sorted by time.
 */
export type GraphHistory = { start: string; days: number; events: [question: number, day: number, rating: 0 | 1 | 2][] };

export type GraphData = { nodes: GraphNode[]; links: GraphLink[]; truncated: boolean; history: GraphHistory };

const MAX_KNOWLEDGE = 2000;
const MAX_QUESTIONS = 3000;
const LINK_RE = /\/knowledge\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

export async function loadGraph(tx: Tx): Promise<GraphData> {
  const [topics, knowledge, tags, questions, qk, qt, kt] = await Promise.all([
    tx<{ id: string; name: string; parentId: string | null; color: string | null }[]>`SELECT id, name, parent_id, color FROM topics WHERE ${tx.owner()} ORDER BY name`,
    tx<{ id: string; title: string; topicId: string | null; summary: string | null; bodyMd: string }[]>`
      SELECT id, title, topic_id, summary, body_md FROM knowledge_items
      WHERE ${tx.owner()} AND archived_at IS NULL ORDER BY updated_at DESC LIMIT ${MAX_KNOWLEDGE + 1}`,
    tx<{ id: string; name: string }[]>`SELECT id, name FROM tags WHERE ${tx.owner()} ORDER BY name`,
    tx<{ id: string; prompt: string; topicId: string | null; type: QuestionType; lastRating: Rating | null; wrong: boolean; isDue: boolean }[]>`
      SELECT q.id, substr(q.prompt, 1, 300) AS prompt, q.topic_id, q.type, rs.last_rating,
        (rs.last_rating IS NOT NULL AND rs.due_at <= ${tx.now}) AS is_due,
        EXISTS (SELECT 1 FROM wrong_book w WHERE w.question_id = q.id AND w.resolved_at IS NULL) AS wrong
      FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${tx.owner("q")} AND q.archived_at IS NULL ORDER BY q.updated_at DESC LIMIT ${MAX_QUESTIONS + 1}`,
    tx<{ questionId: string; knowledgeId: string }[]>`SELECT question_id, knowledge_id FROM question_knowledge WHERE ${tx.owner()}`,
    tx<{ questionId: string; tagId: string }[]>`SELECT question_id, tag_id FROM question_tags WHERE ${tx.owner()}`,
    tx<{ knowledgeId: string; tagId: string }[]>`SELECT knowledge_id, tag_id FROM knowledge_tags WHERE ${tx.owner()}`,
  ]);
  const truncated = knowledge.length > MAX_KNOWLEDGE || questions.length > MAX_QUESTIONS;
  const ks = knowledge.slice(0, MAX_KNOWLEDGE);
  const qs = questions.slice(0, MAX_QUESTIONS);
  const kIds = new Set(ks.map((k) => k.id));
  const qIds = new Set(qs.map((q) => q.id));

  const links: GraphLink[] = [];
  const weight = new Map<string, number>();
  const bump = (id: string) => weight.set(id, (weight.get(id) ?? 0) + 1);

  // Subtopics hang off their parent topic.
  const topicIds = new Set(topics.map((t) => t.id));
  for (const t of topics) {
    if (t.parentId && topicIds.has(t.parentId) && t.parentId !== t.id) {
      links.push({ source: `t:${t.parentId}`, target: `t:${t.id}`, kind: "contains" });
      bump(`t:${t.parentId}`);
    }
  }

  const linkedQuestions = new Set<string>();
  for (const l of qk) {
    if (!kIds.has(l.knowledgeId) || !qIds.has(l.questionId)) continue;
    links.push({ source: `k:${l.knowledgeId}`, target: `q:${l.questionId}`, kind: "tests" });
    linkedQuestions.add(l.questionId);
    bump(`k:${l.knowledgeId}`);
  }
  for (const k of ks) {
    if (k.topicId) links.push({ source: `t:${k.topicId}`, target: `k:${k.id}`, kind: "contains" });
    for (const m of new Set([...k.bodyMd.matchAll(LINK_RE)].map((x) => x[1]))) {
      if (m !== k.id && kIds.has(m)) links.push({ source: `k:${k.id}`, target: `k:${m}`, kind: "mentions" });
    }
  }
  for (const q of qs) {
    if (q.topicId) bump(`t:${q.topicId}`);
    // Questions hang off their knowledge items; unlinked ones off their topic.
    if (q.topicId && !linkedQuestions.has(q.id)) links.push({ source: `t:${q.topicId}`, target: `q:${q.id}`, kind: "contains" });
  }
  for (const l of kt) {
    if (!kIds.has(l.knowledgeId)) continue;
    links.push({ source: `g:${l.tagId}`, target: `k:${l.knowledgeId}`, kind: "tagged" });
    bump(`g:${l.tagId}`);
  }
  for (const l of qt) {
    if (!qIds.has(l.questionId)) continue;
    links.push({ source: `g:${l.tagId}`, target: `q:${l.questionId}`, kind: "tagged" });
    bump(`g:${l.tagId}`);
  }

  const usedTags = new Set(links.filter((l) => l.kind === "tagged").map((l) => l.source));
  const nodes: GraphNode[] = [
    ...topics.map((t) => ({ id: `t:${t.id}`, kind: "topic" as const, label: t.name, topicId: t.id, weight: weight.get(`t:${t.id}`) ?? 0, color: t.color })),
    ...ks.map((k) => ({ id: `k:${k.id}`, kind: "knowledge" as const, label: k.title, topicId: k.topicId, weight: weight.get(`k:${k.id}`) ?? 0, summary: k.summary })),
    ...tags
      .filter((t) => usedTags.has(`g:${t.id}`))
      .map((t) => ({ id: `g:${t.id}`, kind: "tag" as const, label: `#${t.name}`, topicId: null, weight: weight.get(`g:${t.id}`) ?? 0 })),
    ...qs.map((q) => ({ id: `q:${q.id}`, kind: "question" as const, label: mdToPlain(q.prompt, 80), topicId: q.topicId, weight: 0, type: q.type, rating: q.lastRating, wrong: !!q.wrong, due: !!q.isDue })),
  ];
  return { nodes, links, truncated, history: await loadHistory(tx, qs.map((q) => q.id)) };
}

const DAY = 86_400_000;
const RATING_CODE: Record<Rating, 0 | 1 | 2> = { again: 0, hard: 1, good: 2 };

/** The last year's ratings of the questions on the map, compactly (see GraphHistory). */
async function loadHistory(tx: Tx, questionIds: string[]): Promise<GraphHistory> {
  const since = new Date(Math.floor((tx.now.getTime() - 365 * DAY) / DAY) * DAY);
  // The last day is today (UTC days, like the events).
  const days = Math.floor((tx.now.getTime() - since.getTime()) / DAY);
  const index = new Map(questionIds.map((id, i) => [id, i]));
  const logs = questionIds.length
    ? await tx<{ questionId: string; reviewedAt: Date; rating: Rating }[]>`
        SELECT question_id, reviewed_at, rating FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${since} ORDER BY reviewed_at`
    : [];
  const events: GraphHistory["events"] = [];
  for (const l of logs) {
    const i = index.get(l.questionId);
    if (i !== undefined) events.push([i, Math.floor((l.reviewedAt.getTime() - since.getTime()) / DAY), RATING_CODE[l.rating]]);
  }
  return { start: since.toISOString().slice(0, 10), days, events };
}
