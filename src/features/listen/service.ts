import "server-only";
import type { Tx } from "@/lib/db";
import { QUESTION_TYPES, TYPE_LABEL, type AnswerKey, type ChoiceOption, type QuestionType } from "@/lib/question-types";
import { knowledgeQueue } from "@/features/knowledge/review-service";
import type { QuestionFilters } from "@/features/questions/filters";
import { listQuestions } from "@/features/questions/service";

/** Something to listen to: a question with its answer, or a knowledge card (its title, then its text). */
export type ListenItem = {
  kind: "question" | "knowledge";
  id: string;
  label: string;
  topicName: string | null;
  starred: boolean;
  type: QuestionType;
  title: string;
  prompt: string;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  /** The short answer (key points, or a card's summary) and the whole one. */
  keyPointsMd: string;
  answerMd: string;
};

/** In one round at most. */
export const LISTEN_MAX = 50;
/** Code cannot be followed by ear. */
const NOT_BY_EAR: QuestionType[] = ["coding", "output"];

export async function listenQuestions(tx: Tx, f: QuestionFilters): Promise<ListenItem[]> {
  const types = (f.types ?? QUESTION_TYPES).filter((t) => !NOT_BY_EAR.includes(t));
  if (!types.length) return [];
  const { items } = await listQuestions(tx, { ...f, types, status: "active", page: 1, size: LISTEN_MAX });
  if (!items.length) return [];
  const rows = await tx<Omit<ListenItem, "kind" | "label" | "topicName" | "starred">[]>`
    SELECT id, type, title, prompt, options, answer_key, key_points_md, answer_md FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(items.map((q) => q.id))}`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return items.flatMap((q) => {
    const row = byId.get(q.id);
    return row ? [{ ...row, title: row.title ?? "", kind: "question" as const, label: TYPE_LABEL[row.type], topicName: q.topicName, starred: !!q.starredAt }] : [];
  });
}

/** Cards that are due, then ones never reviewed. */
export async function listenKnowledge(tx: Tx): Promise<ListenItem[]> {
  const cards = await knowledgeQueue(tx, { size: LISTEN_MAX });
  if (!cards.length) return [];
  const starred = new Set((await tx<{ id: string }[]>`SELECT id FROM knowledge_items WHERE ${tx.owner()} AND starred_at IS NOT NULL AND id IN ${tx.in(cards.map((c) => c.id))}`).map((r) => r.id));
  return cards.map((c) => ({
    kind: "knowledge", id: c.id, label: "知识点", topicName: c.topicName, starred: starred.has(c.id), type: "essay", title: "", prompt: c.title,
    options: null, answerKey: null, keyPointsMd: c.summary, answerMd: c.bodyMd,
  }));
}
