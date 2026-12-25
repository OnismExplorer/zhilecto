import "server-only";
import { bumpActivity } from "@/features/engagement/service";
import { ActionFailure } from "@/lib/action";
import type { Tx } from "@/lib/db";
import {
  gradeResponse,
  isAnswered,
  isObjective,
  QUESTION_TYPES,
  RATING_SCORE,
  type AnswerKey,
  type ChoiceOption,
  type QuestionType,
  type Response,
} from "@/lib/question-types";
import type { Rating } from "@/lib/review/scheduler";
import { CODING_LIMITS, codingScore, type CodingCase, type Verdict } from "@/lib/coding-task";
import type { CodingKey } from "@/lib/question-types";
import type { AiFeedback } from "@/features/ai/schemas";
import { optionOrders, orderOptions } from "@/features/practice/service";
import { recordAttempt } from "@/features/wrongbook/service";
import { inTopicTree, questionTags, type Tag } from "@/features/taxonomy/service";
import type { LabelColor } from "@/lib/taxonomy";
import type { Fragment } from "@/lib/db/sql";
import { TYPE_LABEL } from "@/lib/question-types";
import type { JudgeProgress } from "@/lib/judge/progress";
import { weightedScore, type ExamConfig } from "./schemas";
import { questionCaseTotals, type JudgeDetail } from "@/features/questions/coding-judge";
import { settleChallenge } from "@/features/challenges/settle";

/**
 * Exams (考试): a fixed set of questions answered without feedback, graded on submission.
 * The server owns the clock: answers after the deadline are refused and an expired exam is
 * submitted automatically the next time it is touched. Answer keys never leave the server
 * before submission. Exams feed the wrong-answer book but do not change the review schedule.
 */

/** Section order of a paper: quick objective questions first, open ones last. */
const PAPER_ORDER: QuestionType[] = ["single", "multiple", "judge", "blank", "ordering", "output", "essay", "design", "coding"];

/** Answers saved within this grace period after the deadline still count (network latency). */
export const DEADLINE_GRACE_MS = 5000;

function poolWhere(tx: Tx, c: ExamConfig) {
  const conds: Fragment[] = [tx`${tx.owner("q")}`, tx`q.archived_at IS NULL`, tx`q.type IN ${tx.in(c.types)}`];
  const topics = c.topics.filter((t) => t !== "none");
  if (c.topics.length) {
    conds.push(
      c.topics.includes("none")
        ? topics.length
          ? tx`(q.topic_id IS NULL OR ${inTopicTree(tx, "q.topic_id", topics)})`
          : tx`q.topic_id IS NULL`
        : inTopicTree(tx, "q.topic_id", topics),
    );
  }
  if (c.knowledge.length) conds.push(tx`EXISTS (SELECT 1 FROM question_knowledge qk WHERE qk.question_id = q.id AND qk.knowledge_id IN ${tx.in(c.knowledge)})`);
  if (c.tags.length) conds.push(tx`EXISTS (SELECT 1 FROM question_tags qt WHERE qt.question_id = q.id AND qt.tag_id IN ${tx.in(c.tags)})`);
  if (c.difficulty.length) conds.push(tx`q.difficulty IN ${tx.in(c.difficulty)}`);
  if (c.source === "wrong") conds.push(tx`EXISTS (SELECT 1 FROM wrong_book w WHERE w.question_id = q.id AND w.resolved_at IS NULL)`);
  if (c.source === "starred") conds.push(tx`q.starred_at IS NOT NULL`);
  return tx.join(conds, " AND ");
}

/** Questions available for a configuration, per type (for the creation form). */
export async function examPool(tx: Tx, c: ExamConfig): Promise<Record<QuestionType, number>> {
  const rows = await tx<{ type: QuestionType; n: number }[]>`
    SELECT q.type, count(*) AS n FROM questions q WHERE ${poolWhere(tx, { ...c, types: [...QUESTION_TYPES] })} GROUP BY q.type`;
  const out = Object.fromEntries(QUESTION_TYPES.map((t) => [t, 0])) as Record<QuestionType, number>;
  for (const r of rows) out[r.type] = r.n;
  return out;
}

/** e.g. "JavaScript 测验 · 单选题 · 10 道" or "综合测验 · 10 道"; types are named only when one or two are chosen. */
function defaultTitle(c: ExamConfig, topicNames: string[], count: number) {
  const scope = c.source === "wrong" ? "错题" : c.source === "starred" ? "收藏" : topicNames.length ? topicNames.slice(0, 2).join("、") + (topicNames.length > 2 ? " 等" : "") : "综合";
  const types = c.types.length <= 2 ? ` · ${c.types.map((t) => TYPE_LABEL[t]).join("、")}` : "";
  // A space only after Latin letters or digits, as elsewhere in the interface.
  return `${scope}${/[\w)]$/.test(scope) ? " " : ""}测验${types} · ${count} 道`.slice(0, 100);
}

/** Questions are drawn at random, then grouped by type like a paper (choice first, coding last). */
export async function createExam(tx: Tx, ownerId: string, c: ExamConfig): Promise<{ examId: string; count: number }> {
  const rows = await tx<{ id: string; type: QuestionType }[]>`
    SELECT q.id, q.type FROM questions q WHERE ${poolWhere(tx, c)} ORDER BY random() LIMIT ${c.count}`;
  if (!rows.length) throw new ActionFailure("NOT_FOUND", "没有符合条件的题目，请调整范围或题型。");
  const order = new Map(PAPER_ORDER.map((t, i) => [t, i]));
  rows.sort((a, b) => order.get(a.type)! - order.get(b.type)!);
  const topicIds = c.topics.filter((t) => t !== "none");
  const topicNames = topicIds.length
    ? (await tx<{ name: string }[]>`SELECT name FROM topics WHERE ${tx.owner()} AND id IN ${tx.in(topicIds)} ORDER BY name`).map((r) => r.name)
    : [];
  if (c.topics.includes("none")) topicNames.push("未分类");
  return insertExam(tx, ownerId, c, c.title || defaultTitle(c, topicNames, rows.length), rows.map((r) => r.id));
}

/** An exam over exactly these questions of the owner's library, in this order (每周挑战 too). */
export async function insertExam(tx: Tx, ownerId: string, c: ExamConfig, title: string, ids: string[]): Promise<{ examId: string; count: number }> {
  const now = tx.now;
  const duration = c.durationMinutes ? c.durationMinutes * 60 : null;
  const [exam] = await tx<{ id: string }[]>`
    INSERT INTO exams (owner_id, title, config, duration_seconds, status, started_at, deadline_at)
    VALUES (${ownerId}, ${title}, ${tx.json(c)}, ${duration}, 'active', ${now},
      ${duration ? new Date(now.getTime() + duration * 1000) : null})
    RETURNING id`;
  const orders = await optionOrders(tx, ids, exam.id);
  await tx`
    INSERT INTO exam_items ${tx.values(
      ids.map((questionId, i) => ({
        ownerId,
        examId: exam.id,
        questionId,
        position: i + 1,
        optionOrder: orders.has(questionId) ? tx.json(orders.get(questionId)) : null,
      })),
    )}`;
  return { examId: exam.id, count: ids.length };
}

export type ExamSummary = {
  id: string;
  title: string;
  status: "active" | "submitted";
  startedAt: Date;
  deadlineAt: Date | null;
  submittedAt: Date | null;
  durationSeconds: number | null;
  autoSubmitted: boolean;
  elapsedMs: number | null;
  total: number;
  answered: number;
  /** Sum of item scores, and how many items are scored (open questions wait for a self-rating). */
  scoreSum: number;
  scored: number;
  /** The judge service is going over its coding answers. */
  judging: ExamJudging | null;
};

export async function listExams(tx: Tx): Promise<ExamSummary[]> {
  const rows = await tx<ExamSummary[]>`
    SELECT e.id, e.title, e.status, e.started_at, e.deadline_at, e.submitted_at, e.duration_seconds, e.auto_submitted, e.elapsed_ms, e.judging,
      count(i.id) AS total, count(i.response) AS answered,
      COALESCE(sum(i.score), 0) AS score_sum, count(i.score) AS scored
    FROM exams e LEFT JOIN exam_items i ON i.exam_id = e.id
    WHERE ${tx.owner("e")}
    GROUP BY e.id, e.title, e.status, e.started_at, e.deadline_at, e.submitted_at, e.duration_seconds, e.auto_submitted, e.elapsed_ms
    ORDER BY e.started_at DESC LIMIT 200`;
  return rows.map((r) => ({ ...r, autoSubmitted: !!r.autoSubmitted, judging: examJudging(r.judging as StoredJudging | null, tx.now) }));
}

/** How far the judge service is with an exam's coding answers. `stopped`: it gave no sign of life for a while (the site was restarted). */
export type ExamJudging = JudgeProgress & { answer: number; answers: number; stopped: boolean };
type StoredJudging = JudgeProgress & { answer: number; answers: number; at: string };

/** Longer than this without a sign of life (one comes at least every 20 seconds), and nobody is judging any more. */
export const JUDGING_LOST_MS = 90_000;

function examJudging(stored: StoredJudging | null, now: Date): ExamJudging | null {
  if (!stored) return null;
  const { at, ...progress } = stored;
  return { ...progress, stopped: now.getTime() - Date.parse(at) > JUDGING_LOST_MS };
}

/** What the runner sees: no answer keys, explanations or grades. */
export type ExamQuestionView = {
  id: string;
  position: number;
  questionId: string;
  type: QuestionType;
  prompt: string;
  title?: string;
  options: ChoiceOption[] | null;
  blankCount: number;
  coding: import("@/lib/question-types").CodingKey | null;
  /** 代码输出题: the code whose output is asked for (never its output). */
  snippet: { language: string; code: string } | null;
  response: Response | null;
  flagged: boolean;
  topicName: string | null;
  difficulty: "easy" | "medium" | "hard";
};

export type ExamResultItem = Omit<ExamQuestionView, "blankCount" | "coding" | "snippet"> & {
  answerKey: AnswerKey | null;
  keyPointsMd: string;
  answerMd: string;
  pitfallsMd: string;
  isCorrect: boolean | null;
  score: number | null;
  selfRating: Rating | null;
  aiFeedback: AiFeedback | null;
  /** Coding: how the answer was judged (null: not judged automatically). */
  judgeResult: JudgeDetail | null;
  topicId: string | null;
  topicColor: LabelColor | null;
  tags: Tag[];
  knowledge: { id: string; title: string }[];
};

type ExamRow = {
  id: string;
  title: string;
  status: "active" | "submitted";
  config: ExamConfig;
  startedAt: Date;
  deadlineAt: Date | null;
  submittedAt: Date | null;
  durationSeconds: number | null;
  autoSubmitted: boolean;
  elapsedMs: number | null;
  judging: StoredJudging | null;
};

export type ExamView =
  | (Omit<ExamRow, "judging"> & { status: "active"; now: Date; /** The clock stands still (维护模式). */ paused: boolean; items: ExamQuestionView[] })
  | (Omit<ExamRow, "judging"> & { status: "submitted"; now: Date; judging: ExamJudging | null; items: ExamResultItem[] });

async function lockExam(tx: Tx, examId: string): Promise<ExamRow | null> {
  const [exam] = await tx<ExamRow[]>`
    SELECT id, title, status, config, started_at, deadline_at, submitted_at, duration_seconds, auto_submitted, elapsed_ms, judging
    FROM exams WHERE ${tx.owner()} AND id = ${examId}${tx.forUpdate()}`;
  return exam ? { ...exam, autoSubmitted: !!exam.autoSubmitted } : null;
}

const expired = (exam: ExamRow, now: Date, grace = 0) => !!exam.deadlineAt && now.getTime() > exam.deadlineAt.getTime() + grace;

/**
 * Loads an exam; an active exam past its deadline is submitted first. `pausedAt`: the clock stopped
 * then (维护模式); the exam is shown as it was and gets the time back afterwards (saveMaintenance).
 */
export async function getExamView(tx: Tx, ownerId: string, examId: string, pausedAt: Date | null = null): Promise<ExamView | null> {
  const now = pausedAt ?? tx.now;
  let exam = await lockExam(tx, examId);
  if (!exam) return null;
  if (exam.status === "active" && expired(exam, now)) {
    await gradeAndClose(tx, ownerId, exam, true);
    exam = (await lockExam(tx, examId))!;
  }
  const rows = await tx<(ExamResultItem & { optionOrder: string[] | null })[]>`
    SELECT i.id, i.position, i.question_id, q.type, q.title, q.prompt, q.options, i.option_order, q.answer_key, i.response, i.flagged,
      t.name AS topic_name, t.color AS topic_color, q.topic_id, q.difficulty, q.key_points_md, q.answer_md, q.pitfalls_md, i.is_correct, i.score,
      i.self_rating, i.ai_feedback, i.judge_result
    FROM exam_items i JOIN questions q ON q.id = i.question_id LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("i")} AND i.exam_id = ${examId}
    ORDER BY i.position`;
  if (exam.status === "active") {
    const items: ExamQuestionView[] = rows.map((r) => ({
      id: r.id,
      position: r.position,
      questionId: r.questionId,
      type: r.type,
      prompt: r.prompt,
      title: r.title,
      options: orderOptions(r.options, r.optionOrder, r.answerKey),
      blankCount: r.type === "blank" && r.answerKey ? (r.answerKey as { blanks: unknown[] }).blanks.length : 0,
      coding: r.type === "coding" ? r.answerKey as import("@/lib/question-types").CodingKey : null,
      snippet: r.type === "output" && r.answerKey && "code" in r.answerKey ? { language: r.answerKey.language, code: r.answerKey.code } : null,
      response: r.response,
      flagged: !!r.flagged,
      topicName: r.topicName,
      difficulty: r.difficulty,
    }));
    const { judging: _judging, ...active } = exam;
    return { ...active, status: "active", now, paused: !!pausedAt, items };
  }
  const links = rows.length
    ? await tx<{ questionId: string; id: string; title: string }[]>`
        SELECT qk.question_id, k.id, k.title FROM question_knowledge qk JOIN knowledge_items k ON k.id = qk.knowledge_id
        WHERE ${tx.owner("qk")} AND qk.question_id IN ${tx.in(rows.map((r) => r.questionId))} AND k.archived_at IS NULL
        ORDER BY qk.created_at`
    : [];
  const tags = await questionTags(tx, rows.map((r) => r.questionId));
  // Results show the options as authored, so letters match the explanation.
  const items: ExamResultItem[] = rows.map(({ optionOrder: _order, ...r }) => ({
    ...r,
    tags: tags.get(r.questionId) ?? [],
    flagged: !!r.flagged,
    knowledge: links.filter((l) => l.questionId === r.questionId).map(({ id, title }) => ({ id, title })),
  }));
  return { ...exam, status: "submitted", now, judging: examJudging(exam.judging, tx.now), items };
}

async function lockActive(tx: Tx, ownerId: string, examId: string) {
  const exam = await lockExam(tx, examId);
  if (!exam) throw new ActionFailure("NOT_FOUND", "考试不存在。");
  if (exam.status !== "active") throw new ActionFailure("CONFLICT", "考试已经交卷。", { reason: "EXAM_CLOSED" });
  if (expired(exam, tx.now, DEADLINE_GRACE_MS)) {
    await gradeAndClose(tx, ownerId, exam, true);
    throw new ActionFailure("CONFLICT", "考试时间已到，已自动交卷。", { reason: "EXAM_CLOSED" });
  }
  return exam;
}

/** Autosave of one answer (and its review flag). No feedback is returned. */
export async function saveExamAnswer(
  tx: Tx,
  ownerId: string,
  input: { examId: string; itemId: string; response?: Response | null; flagged?: boolean },
): Promise<{ savedAt: Date }> {
  await lockActive(tx, ownerId, input.examId);
  const sets = [tx`answered_at = ${tx.now}`];
  if (input.response !== undefined) sets.push(tx`response = ${input.response && isAnswered(input.response) ? tx.json(input.response) : null}`);
  if (input.flagged !== undefined) sets.push(tx`flagged = ${input.flagged}`);
  const res = await tx`UPDATE exam_items SET ${tx.join(sets, ", ")} WHERE ${tx.owner()} AND id = ${input.itemId} AND exam_id = ${input.examId}`;
  if (!res.count) throw new ActionFailure("NOT_FOUND", "考试题目不存在。");
  return { savedAt: tx.now };
}

type Judged = Map<string, { correct: boolean; score: number; detail?: JudgeDetail }>;

/** Grades every item, closes the exam and updates the wrong-answer book. */
async function gradeAndClose(tx: Tx, ownerId: string, exam: ExamRow, auto: boolean, judged: Judged = new Map()) {
  const items = await tx<{ id: string; questionId: string; type: QuestionType; answerKey: AnswerKey | null; response: Response | null }[]>`
    SELECT i.id, i.question_id, q.type, q.answer_key, i.response
    FROM exam_items i JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.exam_id = ${exam.id}`;
  for (const it of items) {
    let correct: boolean | null;
    let score: number | null;
    if (isObjective(it.type)) ({ correct, score } = gradeResponse(it.type, it.answerKey, it.response));
    else if (!isAnswered(it.response)) [correct, score] = [false, 0];
    else if (judged.has(it.id)) ({ correct, score } = judged.get(it.id)!);
    // Answered open questions wait for the self-rating on the result page.
    else [correct, score] = [null, null];
    const detail = isAnswered(it.response) ? judged.get(it.id)?.detail : undefined;
    await tx`UPDATE exam_items SET is_correct = ${correct}, score = ${score}, judge_result = ${detail ? tx.json(detail) : null} WHERE ${tx.owner()} AND id = ${it.id}`;
    // Unanswered questions count as wrong in the score but say nothing about what the user knows,
    // so they do not enter (or reset) the wrong-answer book.
    if (correct !== null && isAnswered(it.response)) await recordAttempt(tx, ownerId, it.questionId, correct ? "right" : "wrong", "exam");
  }
  await bumpActivity(tx, ownerId, items.filter((it) => isAnswered(it.response)).length);
  const now = tx.now;
  // Time on the server clock, capped at the time limit.
  const end = exam.deadlineAt && now > exam.deadlineAt ? exam.deadlineAt : now;
  await tx`
    UPDATE exams SET status = 'submitted', submitted_at = ${now}, auto_submitted = ${auto},
      elapsed_ms = ${Math.max(0, end.getTime() - exam.startedAt.getTime())}
    WHERE ${tx.owner()} AND id = ${exam.id}`;
  await settleChallenge(tx, ownerId, exam.id);
}

/** Grades that arrive after the exam was closed. They fill in answers that still wait for a self-rating. */
export async function addGrades(tx: Tx, ownerId: string, examId: string, judged: Judged) {
  const waiting = await tx<{ id: string; questionId: string }[]>`
    SELECT i.id, i.question_id FROM exam_items i JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.exam_id = ${examId} AND q.type = 'coding' AND i.is_correct IS NULL AND i.self_rating IS NULL AND i.id IN ${tx.in([...judged.keys()])}`;
  for (const it of waiting) {
    const { correct, score, detail } = judged.get(it.id)!;
    await tx`UPDATE exam_items SET is_correct = ${correct}, score = ${score}, judge_result = ${detail ? tx.json(detail) : null} WHERE ${tx.owner()} AND id = ${it.id}`;
    await recordAttempt(tx, ownerId, it.questionId, correct ? "right" : "wrong", "exam");
  }
}

/** Marks an exam's coding answers as being judged. False: they already are. */
export async function beginJudging(tx: Tx, examId: string, answers: number): Promise<boolean> {
  const exam = await lockExam(tx, examId);
  if (!exam) throw new ActionFailure("NOT_FOUND", "考试不存在。");
  if (exam.status !== "submitted") throw new ActionFailure("CONFLICT", "交卷后才能评测。");
  const current = examJudging(exam.judging, tx.now);
  if (current && !current.stopped) return false;
  await tx`UPDATE exams SET judging_seen_at = NULL WHERE ${tx.owner()} AND id = ${examId}`;
  await saveJudging(tx, examId, { done: 0, total: 0, answer: 1, answers });
  return true;
}

/** How far it is, and a sign of life. False: the exam was deleted meanwhile. */
export async function saveJudging(tx: Tx, examId: string, progress: JudgeProgress & { answer: number; answers: number }): Promise<boolean> {
  const stored: StoredJudging = { ...progress, at: tx.now.toISOString() };
  const res = await tx`UPDATE exams SET judging = ${tx.json(stored)} WHERE ${tx.owner()} AND id = ${examId}`;
  return res.count > 0;
}

/** Asked every few seconds by a page that shows the exam: how far the judge is; null: done. */
export async function watchJudging(tx: Tx, examId: string, { write = true } = {}): Promise<ExamJudging | null> {
  const [exam] = await tx<{ judging: StoredJudging | null; judgingSeenAt: Date | null }[]>`SELECT judging, judging_seen_at FROM exams WHERE ${tx.owner()} AND id = ${examId}`;
  if (!exam?.judging) return null;
  if (write && (!exam.judgingSeenAt || tx.now.getTime() - exam.judgingSeenAt.getTime() > 5000)) {
    await tx`UPDATE exams SET judging_seen_at = ${tx.now} WHERE ${tx.owner()} AND id = ${examId}`;
  }
  return examJudging(exam.judging, tx.now);
}

/** The judge is done with an exam: its title, points, and whether a page was watching just now. Null: it was deleted. */
export async function endJudging(tx: Tx, examId: string) {
  const exam = await lockExam(tx, examId);
  if (!exam) return null;
  const [{ judgingSeenAt }] = await tx<{ judgingSeenAt: Date | null }[]>`SELECT judging_seen_at FROM exams WHERE ${tx.owner()} AND id = ${examId}`;
  await tx`UPDATE exams SET judging = NULL, judging_seen_at = NULL WHERE ${tx.owner()} AND id = ${examId}`;
  const items = await tx<{ type: QuestionType; score: number | null }[]>`
    SELECT q.type, i.score FROM exam_items i JOIN questions q ON q.id = i.question_id WHERE ${tx.owner("i")} AND i.exam_id = ${examId}`;
  return { title: exam.title, points: weightedScore(exam.config, items), watched: !!judgingSeenAt && tx.now.getTime() - judgingSeenAt.getTime() < 12_000 };
}

/** `timeUp`: the client's countdown reached zero (recorded as an automatic submission). */
export async function submitExam(tx: Tx, ownerId: string, examId: string, timeUp = false, judged?: Judged): Promise<{ autoSubmitted: boolean }> {
  const exam = await lockExam(tx, examId);
  if (!exam) throw new ActionFailure("NOT_FOUND", "考试不存在。");
  if (exam.status === "submitted") {
    if (judged?.size) await addGrades(tx, ownerId, examId, judged);
    return { autoSubmitted: exam.autoSubmitted };
  }
  // Late submissions (beyond the grace period) are recorded as automatic.
  const auto = (timeUp && !!exam.deadlineAt) || expired(exam, tx.now, DEADLINE_GRACE_MS);
  await gradeAndClose(tx, ownerId, exam, auto, judged);
  return { autoSubmitted: auto };
}

/** Self-rating of an open question after submission; the first rating updates the wrong-answer book. */
export async function rateExamItem(tx: Tx, ownerId: string, input: { examId: string; itemId: string; rating: Rating }) {
  const [item] = await tx<{ status: string; questionId: string; type: QuestionType; selfRating: Rating | null; isCorrect: boolean | null }[]>`
    SELECT e.status, i.question_id, q.type, i.self_rating, i.is_correct
    FROM exam_items i JOIN exams e ON e.id = i.exam_id JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.id = ${input.itemId} AND i.exam_id = ${input.examId}${tx.forUpdate("i")}`;
  if (!item) throw new ActionFailure("NOT_FOUND", "考试题目不存在。");
  if (item.status !== "submitted") throw new ActionFailure("CONFLICT", "交卷后才能自评。");
  if (isObjective(item.type) || item.isCorrect !== null) throw new ActionFailure("VALIDATION", "这道题已自动判分。");
  await tx`UPDATE exam_items SET self_rating = ${input.rating}, score = ${RATING_SCORE[input.rating]} WHERE ${tx.owner()} AND id = ${input.itemId}`;
  if (!item.selfRating) {
    await recordAttempt(tx, ownerId, item.questionId, input.rating === "again" ? "wrong" : input.rating === "good" ? "right" : "unsure", "exam");
  }
  return { rating: input.rating };
}

/** Coding answers of an exam that have no grade or self-rating yet, for the judge, with how many cases each question has. */
export async function codingAnswers(tx: Tx, examId: string) {
  const rows = await tx<{ id: string; questionId: string; response: Response | null; answerKey: CodingKey | null }[]>`
    SELECT i.id, i.question_id, i.response, q.answer_key FROM exam_items i JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.exam_id = ${examId} AND q.type = 'coding' AND i.is_correct IS NULL AND i.self_rating IS NULL AND i.response IS NOT NULL
    ORDER BY i.position`;
  const totals = await questionCaseTotals(tx, rows.map((r) => r.questionId), { archived: true });
  return rows.map((r) => ({ ...r, caseTotal: totals.get(r.questionId) ?? 0 }));
}

/** Every test case of one coding answer of an active exam. */
export async function codingAnswerCases(tx: Tx, examId: string, itemId: string): Promise<CodingCase[]> {
  const [row] = await tx<{ answerKey: CodingKey | null; judgeCases: CodingCase[] | null }[]>`
    SELECT q.answer_key, q.judge_cases FROM exam_items i JOIN questions q ON q.id = i.question_id JOIN exams e ON e.id = i.exam_id
    WHERE ${tx.owner("i")} AND i.exam_id = ${examId} AND i.id = ${itemId} AND q.type = 'coding' AND e.status = 'active' AND i.response IS NOT NULL`;
  return row ? [...(row.answerKey?.samples ?? []), ...(row.judgeCases ?? [])] : [];
}

/** A coding answer judged in the learner's browser when the exam is submitted (every case). */
export type BrowserJudged = { itemId: string; verdict: Verdict; passed: number; total: number; sample?: { index: number; verdict: Verdict; actual?: string; message?: string } };

/**
 * Grades the answers the browser judged: only coding answers of this exam in a language judged in
 * the browser here (`route`), each over every one of its cases. The failed sample's input and
 * expected output come from the question, not from the browser.
 */
export function browserGrades(answers: Awaited<ReturnType<typeof codingAnswers>>, results: BrowserJudged[], route: (language: string, key: CodingKey) => "server" | "browser" | null): Judged {
  const out: Judged = new Map();
  for (const r of results) {
    const a = answers.find((x) => x.id === r.itemId);
    if (!a || a.response?.kind !== "code" || !a.answerKey) continue;
    const key = a.answerKey;
    if (route(a.response.language ?? key.language, key) !== "browser") continue;
    const samples = key.samples ?? [];
    if (r.total !== a.caseTotal || r.passed > r.total) continue;
    const s = r.sample && r.sample.index < samples.length ? samples[r.sample.index] : null;
    const sample = s && r.sample ? { index: r.sample.index, verdict: r.sample.verdict, input: s.stdin, expected: s.expected, ...(r.sample.actual !== undefined ? { actual: r.sample.actual.slice(0, CODING_LIMITS.caseChars) } : {}), ...(r.sample.message ? { message: r.sample.message.slice(0, 500) } : {}) } : undefined;
    out.set(r.itemId, { ...codingScore(r.passed, r.total, key.mode ?? "oi"), detail: { verdict: r.verdict, passed: r.passed, total: r.total, by: "browser", ...(sample ? { sample } : {}) } });
  }
  return out;
}

export async function examItemForAi(tx: Tx, examId: string, itemId: string) {
  const [item] = await tx<{ questionId: string; response: Response | null; status: string }[]>`
    SELECT i.question_id, i.response, e.status FROM exam_items i JOIN exams e ON e.id = i.exam_id
    WHERE ${tx.owner("i")} AND i.id = ${itemId} AND i.exam_id = ${examId}`;
  return item ?? null;
}

export async function saveExamAiFeedback(tx: Tx, itemId: string, feedback: unknown) {
  await tx`UPDATE exam_items SET ai_feedback = ${tx.json(feedback)} WHERE ${tx.owner()} AND id = ${itemId}`;
}

export async function deleteExam(tx: Tx, examId: string) {
  const res = await tx`DELETE FROM exams WHERE ${tx.owner()} AND id = ${examId}`;
  if (!res.count) throw new ActionFailure("NOT_FOUND", "考试不存在。");
}
