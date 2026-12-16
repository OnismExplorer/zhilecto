import "server-only";
import type { Tx } from "@/lib/db";

/**
 * Wrong-answer book (错题本). A question enters when it is answered wrongly (an objective
 * question graded wrong, or a self-rating of "不会") in practice or an exam, and leaves after it
 * is answered correctly twice in a row (or when the user removes it).
 */
export const RESOLVE_AFTER = 2;

export type Attempt = "wrong" | "right" | "unsure";

export async function recordAttempt(tx: Tx, ownerId: string, questionId: string, attempt: Attempt, source: "practice" | "exam") {
  if (attempt === "wrong") {
    await tx`
      INSERT INTO wrong_book (question_id, owner_id, wrong_count, correct_streak, last_source, added_at, last_wrong_at)
      VALUES (${questionId}, ${ownerId}, 1, 0, ${source}, ${tx.now}, ${tx.now})
      ON CONFLICT (question_id) DO UPDATE SET
        wrong_count = wrong_book.wrong_count + 1, correct_streak = 0, last_source = EXCLUDED.last_source,
        last_wrong_at = EXCLUDED.last_wrong_at,
        added_at = CASE WHEN wrong_book.resolved_at IS NULL THEN wrong_book.added_at ELSE EXCLUDED.added_at END,
        resolved_at = NULL`;
    return;
  }
  if (attempt === "unsure") {
    await tx`UPDATE wrong_book SET correct_streak = 0 WHERE ${tx.owner()} AND question_id = ${questionId} AND resolved_at IS NULL`;
    return;
  }
  await tx`
    UPDATE wrong_book SET resolved_at = CASE WHEN correct_streak + 1 >= ${RESOLVE_AFTER} THEN ${tx.now} ELSE NULL END,
      correct_streak = correct_streak + 1
    WHERE ${tx.owner()} AND question_id = ${questionId} AND resolved_at IS NULL`;
}

export type WrongEntry = {
  questionId: string;
  type: string;
  prompt: string;
  topicId: string | null;
  topicName: string | null;
  wrongCount: number;
  correctStreak: number;
  lastSource: "practice" | "exam";
  lastWrongAt: Date;
  resolvedAt: Date | null;
};

export async function listWrongBook(tx: Tx, opts: { resolved?: boolean; topic?: string } = {}): Promise<WrongEntry[]> {
  const topic = opts.topic === "none" ? tx`AND q.topic_id IS NULL` : opts.topic ? tx`AND q.topic_id = ${opts.topic}` : tx``;
  return tx<WrongEntry[]>`
    SELECT w.question_id, q.type, substr(q.prompt, 1, 400) AS prompt, q.topic_id, t.name AS topic_name, w.wrong_count,
      w.correct_streak, w.last_source, w.last_wrong_at, w.resolved_at
    FROM wrong_book w JOIN questions q ON q.id = w.question_id LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("w")} AND q.archived_at IS NULL AND w.resolved_at ${opts.resolved ? tx`IS NOT NULL` : tx`IS NULL`} ${topic}
    ORDER BY w.last_wrong_at DESC LIMIT 500`;
}

export async function wrongBookCount(tx: Tx) {
  const [row] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM wrong_book w JOIN questions q ON q.id = w.question_id
    WHERE ${tx.owner("w")} AND w.resolved_at IS NULL AND q.archived_at IS NULL`;
  return row.n;
}

export async function removeFromWrongBook(tx: Tx, questionIds: string[]) {
  if (!questionIds.length) return 0;
  const res = await tx`DELETE FROM wrong_book WHERE ${tx.owner()} AND question_id IN ${tx.in(questionIds)}`;
  return res.count;
}
