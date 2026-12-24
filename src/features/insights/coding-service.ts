import "server-only";
import type { Tx } from "@/lib/db";
import type { Verdict } from "@/lib/coding-task";
import { mdToPlain } from "@/lib/plain-text";
import type { CodeSubmissionView } from "@/features/practice/coding";
import type { CodingQuestionInfo, JudgedSubmission } from "./coding-stats";

/** Submissions read for the statistics at most (the latest ones). */
export const MAX_SUBMISSIONS = 5000;

/** Judged answers since a date, the latest first: submissions in practice and coding answers of exams. */
export async function judgedSubmissions(tx: Tx, since: Date | null): Promise<JudgedSubmission[]> {
  const language = tx.byDialect({ postgres: "i.response->>'language'", sqlite: "json_extract(i.response, '$.language')", mysql: "JSON_UNQUOTE(JSON_EXTRACT(i.response, '$.language'))" });
  const [practice, exams] = await Promise.all([
    tx<(Omit<JudgedSubmission, "taskId" | "at" | "examId"> & { sessionItemId: string | null; createdAt: Date })[]>`
      SELECT id, question_id, session_item_id, attempt, language, verdict, passed, total, spent_ms, created_at FROM code_submissions
      WHERE ${tx.owner()} ${since ? tx`AND created_at >= ${since}` : tx``} ORDER BY created_at DESC, attempt DESC LIMIT ${MAX_SUBMISSIONS}`,
    tx<{ id: string; questionId: string; examId: string; submittedAt: Date; language: string | null; judgeResult: { verdict: Verdict; passed: number; total: number } }[]>`
      SELECT i.id, i.question_id, i.exam_id, e.submitted_at, ${language} AS language, i.judge_result
      FROM exam_items i JOIN exams e ON e.id = i.exam_id
      WHERE ${tx.owner("i")} AND e.status = 'submitted' AND i.judge_result IS NOT NULL ${since ? tx`AND e.submitted_at >= ${since}` : tx``}
      ORDER BY e.submitted_at DESC LIMIT ${MAX_SUBMISSIONS}`,
  ]);
  return [
    ...practice.map(({ sessionItemId, createdAt, ...s }) => ({ ...s, taskId: sessionItemId ?? s.id, at: createdAt, examId: null })),
    ...exams.map((x) => ({ id: x.id, questionId: x.questionId, taskId: x.id, attempt: 1, language: x.language ?? "", verdict: x.judgeResult.verdict, passed: x.judgeResult.passed, total: x.judgeResult.total, spentMs: null, at: x.submittedAt, examId: x.examId })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** The account's coding questions, archived ones included. */
export async function codingQuestions(tx: Tx): Promise<Map<string, CodingQuestionInfo>> {
  const [rows, tags] = await Promise.all([
    tx<(Omit<CodingQuestionInfo, "tags"> & { prompt: string })[]>`
      SELECT q.id, q.title, substr(q.prompt, 1, 200) AS prompt, q.topic_id, t.name AS topic_name, q.difficulty
      FROM questions q LEFT JOIN topics t ON t.id = q.topic_id WHERE ${tx.owner("q")} AND q.type = 'coding' AND q.deleted_at IS NULL`,
    tx<{ questionId: string; name: string }[]>`
      SELECT qt.question_id, tg.name FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id JOIN questions q ON q.id = qt.question_id
      WHERE ${tx.owner("qt")} AND q.type = 'coding'`,
  ]);
  const map = new Map(rows.map(({ prompt, ...q }) => [q.id, { ...q, title: q.title?.trim() || mdToPlain(prompt, 60), tags: [] as string[] }]));
  for (const t of tags) map.get(t.questionId)?.tags.push(t.name);
  return map;
}

/** How often a question was submitted in practice, and accepted. */
export async function submissionCounts(tx: Tx, questionId?: string): Promise<{ total: number; accepted: number }> {
  const [row] = await tx<{ total: number; accepted: number }[]>`
    SELECT count(*) AS total, count(*) FILTER (WHERE verdict = 'AC') AS accepted FROM code_submissions
    WHERE ${tx.owner()} ${questionId ? tx`AND question_id = ${questionId}` : tx``}`;
  return { total: Number(row.total), accepted: Number(row.accepted) };
}

/** A question's submissions with their code, from every practice session: one page, and one more to compare with. */
export async function questionSubmissions(tx: Tx, questionId: string, limit: number): Promise<CodeSubmissionView[]> {
  return tx<CodeSubmissionView[]>`
    SELECT id, attempt, language, verdict, passed, total, judged_by, created_at, code, spent_ms FROM code_submissions
    WHERE ${tx.owner()} AND question_id = ${questionId} ORDER BY created_at DESC, attempt DESC LIMIT ${limit}`;
}
