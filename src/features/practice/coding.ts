import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import type { Verdict } from "@/lib/coding-task";
import type { Rating } from "@/lib/review/scheduler";
import { recordAttempt } from "@/features/wrongbook/service";
import { questionCaseCount } from "@/features/questions/coding-judge";
import { rateItem, recordElapsed, type RateResult } from "./service";
import { mdToPlain } from "@/lib/plain-text";

/**
 * Coding questions in practice: the learner submits as often as they like; each submission is
 * judged (by the judge service, or in their browser) and kept. The first accepted submission
 * schedules the next review by itself — no self-rating:
 *
 *   accepted on the first submission → 熟悉 (good)
 *   accepted after failed submissions → 模糊 (hard)
 *   accepted after looking at the reference answer → 不会 (again)
 *   accepted after asking for an AI hint            → at best 模糊 (hard)
 *
 * Giving up is an ordinary 不会 rating.
 */
export type CodeSubmissionView = { id: string; attempt: number; language: string; verdict: Verdict; passed: number; total: number; judgedBy: "server" | "browser"; createdAt: Date; code: string; /** Time spent on the question up to this submission. */ spentMs: number | null };

export async function itemSubmissions(tx: Tx, itemIds: string[]): Promise<Map<string, CodeSubmissionView[]>> {
  const map = new Map<string, CodeSubmissionView[]>();
  if (!itemIds.length) return map;
  const rows = await tx<(CodeSubmissionView & { sessionItemId: string })[]>`
    SELECT id, session_item_id, attempt, language, verdict, passed, total, judged_by, created_at, code, spent_ms FROM code_submissions
    WHERE ${tx.owner()} AND session_item_id IN ${tx.in(itemIds)} ORDER BY attempt DESC`;
  for (const { sessionItemId, ...s } of rows) map.set(sessionItemId, [...(map.get(sessionItemId) ?? []), s]);
  return map;
}

/** Rating for an accepted submission. */
export function acceptedRating(failedBefore: number, viewedAnswer: boolean, hinted = false): Rating {
  if (viewedAnswer) return "again";
  return failedBefore > 0 || hinted ? "hard" : "good";
}

/** A day: a page left open longer than that says nothing about the question. */
const MAX_SPENT_MS = 86_400_000;

export type SubmitResult = { submission: CodeSubmissionView; rated: RateResult | null };

export async function submitCode(
  tx: Tx,
  ownerId: string,
  input: {
    sessionId: string;
    itemId: string;
    language: string;
    code: string;
    result: { verdict: Verdict; passed: number; total: number };
    judgedBy: "server" | "browser";
    viewedAnswer: boolean;
    /** An AI hint was used before this submission. */
    hinted?: boolean;
    requestId: string;
    expectedStateVersion: number;
    elapsedMs?: number;
    /** Visible time on this question since it was opened, or since the last submission. */
    spentMs?: number;
  },
): Promise<SubmitResult> {
  const [item] = await tx<{ status: string; sessionStatus: string; questionId: string; type: string }[]>`
    SELECT i.status, s.status AS session_status, i.question_id, q.type
    FROM practice_session_items i JOIN practice_sessions s ON s.id = i.session_id JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.id = ${input.itemId} AND i.session_id = ${input.sessionId}${tx.forUpdate("i")}`;
  if (!item || item.type !== "coding") throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
  // Once the question is rated, further submissions are only recorded (also after the session ended).
  if (item.status === "pending" && item.sessionStatus !== "active" && item.sessionStatus !== "paused") {
    throw new ActionFailure("CONFLICT", "这次练习已经结束。", { reason: "SESSION_CLOSED" });
  }
  if (item.status !== "pending" && item.status !== "rated") throw new ActionFailure("CONFLICT", "这道题已跳过或不可用。", { reason: "NOT_PENDING" });
  if (input.elapsedMs !== undefined) await recordElapsed(tx, input.sessionId, input.elapsedMs);
  const { result } = input;
  // Results from the browser cover the test cases practice judges (the first 60 %).
  if (input.judgedBy === "browser" && result.total !== (await questionCaseCount(tx, item.questionId, "practice"))) {
    throw new ActionFailure("CONFLICT", "测试用例已更新，请刷新页面后重新提交。");
  }
  const [prior] = await tx<{ n: number; failed: number; spent: number }[]>`
    SELECT count(*) AS n, COALESCE(sum(CASE WHEN verdict <> 'AC' THEN 1 ELSE 0 END), 0) AS failed, COALESCE(max(spent_ms), 0) AS spent
    FROM code_submissions WHERE ${tx.owner()} AND session_item_id = ${input.itemId}`;
  const [row] = await tx<CodeSubmissionView[]>`
    INSERT INTO code_submissions (owner_id, question_id, session_item_id, attempt, language, code, verdict, passed, total, judged_by, spent_ms)
    VALUES (${ownerId}, ${item.questionId}, ${input.itemId}, ${Number(prior.n) + 1}, ${input.language}, ${input.code}, ${result.verdict}, ${result.passed}, ${result.total}, ${input.judgedBy}, ${input.spentMs === undefined ? null : Math.min(Number(prior.spent) + Math.round(input.spentMs), MAX_SPENT_MS)})
    RETURNING id, attempt, language, verdict, passed, total, judged_by, created_at, code, spent_ms`;
  await tx`
    UPDATE practice_session_items SET response = ${tx.json({ kind: "code", code: input.code, language: input.language })}, updated_at = ${tx.now}
    WHERE ${tx.owner()} AND id = ${input.itemId}`;
  if (result.verdict !== "AC" || item.status !== "pending") return { submission: row, rated: null };

  await tx`UPDATE practice_session_items SET is_correct = true, score = 1 WHERE ${tx.owner()} AND id = ${input.itemId}`;
  await recordAttempt(tx, ownerId, item.questionId, input.viewedAnswer ? "unsure" : "right", "practice");
  const rated = await rateItem(tx, ownerId, {
    sessionId: input.sessionId,
    itemId: input.itemId,
    rating: acceptedRating(Number(prior.failed), input.viewedAnswer, input.hinted),
    requestId: input.requestId,
    expectedStateVersion: input.expectedStateVersion,
  });
  return { submission: row, rated };
}

export type NextCoding = { id: string; title: string; difficulty: "easy" | "medium" | "hard"; reason: string };

const LEVEL = { easy: 0, medium: 1, hard: 2 } as const;

/**
 * 接着练: coding questions like the ones in this session (shared tags count most, then the same
 * topic; the same difficulty or one step up is preferred) that were never accepted and are not in
 * the session. Nothing unrelated is suggested.
 */
export async function nextCodingQuestions(tx: Tx, sessionId: string, limit = 3): Promise<NextCoding[]> {
  const done = await tx<{ id: string; topicId: string | null; difficulty: keyof typeof LEVEL }[]>`
    SELECT q.id, q.topic_id, q.difficulty FROM practice_session_items i JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.session_id = ${sessionId} AND q.type = 'coding'`;
  if (!done.length) return [];
  const doneTags = await tx<{ tagId: string; name: string }[]>`
    SELECT DISTINCT qt.tag_id, t.name FROM question_tags qt JOIN tags t ON t.id = qt.tag_id
    WHERE ${tx.owner("qt")} AND qt.question_id IN ${tx.in(done.map((d) => d.id))}`;
  const topics = [...new Set(done.map((d) => d.topicId).filter((t): t is string => !!t))];
  const tagIds = doneTags.map((t) => t.tagId);
  if (!topics.length && !tagIds.length) return [];
  const related = [
    ...(topics.length ? [tx`q.topic_id IN ${tx.in(topics)}`] : []),
    ...(tagIds.length ? [tx`EXISTS (SELECT 1 FROM question_tags x WHERE x.question_id = q.id AND x.tag_id IN ${tx.in(tagIds)})`] : []),
  ];
  const candidates = await tx<{ id: string; title: string; prompt: string; topicId: string | null; topicName: string | null; difficulty: keyof typeof LEVEL }[]>`
    SELECT q.id, q.title, q.prompt, q.topic_id, t.name AS topic_name, q.difficulty
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND q.type = 'coding' AND q.id NOT IN ${tx.in(done.map((d) => d.id))}
      AND NOT EXISTS (SELECT 1 FROM code_submissions cs WHERE cs.question_id = q.id AND cs.verdict = 'AC')
      AND (${tx.join(related, " OR ")})
    LIMIT 200`;
  if (!candidates.length) return [];
  const tagsOf = await tx<{ questionId: string; tagId: string }[]>`
    SELECT question_id, tag_id FROM question_tags WHERE ${tx.owner()} AND question_id IN ${tx.in(candidates.map((c) => c.id))}`;
  const tagName = new Map(doneTags.map((t) => [t.tagId, t.name]));
  const level = Math.max(...done.map((d) => LEVEL[d.difficulty] ?? 1));
  return candidates
    .map((c) => {
      const shared = tagsOf
        .filter((t) => t.questionId === c.id && tagName.has(t.tagId))
        .map((t) => tagName.get(t.tagId)!)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const sameTopic = !!c.topicId && topics.includes(c.topicId);
      const step = (LEVEL[c.difficulty] ?? 1) - level;
      const score = shared.length * 2 + (sameTopic ? 1 : 0) + (step === 0 || step === 1 ? 1 : 0);
      const reason = shared.length ? `同标签：${shared.slice(0, 2).join("、")}` : `同专题：${c.topicName ?? ""}`;
      return { id: c.id, title: c.title?.trim() || mdToPlain(c.prompt, 40), difficulty: c.difficulty, reason, score };
    })
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map(({ score: _score, ...n }) => n);
}
