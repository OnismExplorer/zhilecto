import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { LIMITS } from "@/lib/validation/limits";

/** Longest personal note on a question. */
export const NOTE_MAX = LIMITS.noteMax;

/**
 * Personal notes on a question (my understanding, the trap I fell into): private, kept apart from
 * the reference answer and "我的回答", and editable right after answering. An empty note is removed.
 */
export async function questionNotes(tx: Tx, questionIds: string[]): Promise<Map<string, { bodyMd: string; updatedAt: Date }>> {
  if (!questionIds.length) return new Map();
  const rows = await tx<{ questionId: string; bodyMd: string; updatedAt: Date }[]>`
    SELECT question_id, body_md, updated_at FROM question_notes WHERE ${tx.owner()} AND question_id IN ${tx.in([...new Set(questionIds)])}`;
  return new Map(rows.map((r) => [r.questionId, { bodyMd: r.bodyMd, updatedAt: r.updatedAt }]));
}

export async function saveQuestionNote(tx: Tx, ownerId: string, questionId: string, body: string): Promise<{ bodyMd: string; updatedAt: Date | null }> {
  const [q] = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND id = ${questionId}${tx.forShare()}`;
  if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在。");
  const text = body.replace(/\r\n?/g, "\n");
  if (!text.trim()) {
    await tx`DELETE FROM question_notes WHERE ${tx.owner()} AND question_id = ${questionId}`;
    return { bodyMd: "", updatedAt: null };
  }
  await tx`
    INSERT INTO question_notes (owner_id, question_id, body_md, created_at, updated_at) VALUES (${ownerId}, ${questionId}, ${text}, ${tx.now}, ${tx.now})
    ON CONFLICT (question_id) DO UPDATE SET body_md = ${text}, updated_at = ${tx.now}`;
  return { bodyMd: text, updatedAt: tx.now };
}
