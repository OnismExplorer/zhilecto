import "server-only";
import { bumpActivity } from "@/features/engagement/service";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { applyRating, type Rating, type ReviewState } from "@/lib/review/scheduler";
import type { LabelColor } from "@/lib/taxonomy";
import { gradeResponse, isObjective, keepsOptionOrder, shuffled, suggestedRating, type AnswerKey, type ChoiceOption, type QuestionType, type Response } from "@/lib/question-types";
import type { AiFeedback, AiReview } from "@/features/ai/schemas";
import { loadSchedulerConfig, recordQuestionRating } from "@/features/review/service";
import { recordAttempt } from "@/features/wrongbook/service";
import { DEFAULT_TIMEZONE, startOfLocalDay, startOfNextLocalDay } from "@/lib/time";
import { questionWhere } from "@/features/questions/service";
import { planSearch } from "@/features/search/synonyms";
import type { QuestionFilters } from "@/features/questions/filters";
import { practiceCaseCount } from "@/lib/coding-task";
import { questionCaseTotals } from "@/features/questions/coding-judge";
import { itemSubmissions, type CodeSubmissionView } from "./coding";
import { inTopicTree, questionTags, type Tag } from "@/features/taxonomy/service";
import { questionNotes } from "@/features/questions/notes";
import { randomUUID } from "node:crypto";
import { PRACTICE_MAX, PRESETS_MAX, storedPresets, type PracticeConfig, type PracticeFilters, type PracticePreset } from "./practice-config";

export { PRACTICE_MAX };

/** "About N minutes" presets → question counts (GOAL §5.1). Counts, not time predictions. */
export const DURATION_PRESETS = [
  { minutes: 3, count: 3 },
  { minutes: 5, count: 5 },
  { minutes: 15, count: 10 },
] as const;
export const CUSTOM_SESSION_SIZES = [10, 20] as const;

export type Profile = {
  timezone: string;
  dailyNewLimit: number;
  dailyGoal: number;
  version: number;
  scheduler: "fixed" | "fsrs";
  schedulerParams: unknown;
};

/** The user's profile; created with defaults on first access (e.g. accounts made via GitHub). */
export async function getProfile(tx: Tx, ownerId: string): Promise<Profile> {
  const [row] = await tx<Profile[]>`
    SELECT timezone, daily_new_limit, daily_goal, version, scheduler, scheduler_params FROM profiles WHERE owner_id = ${ownerId}`;
  if (row) return row;
  const [created] = await tx<Profile[]>`
    INSERT INTO profiles (owner_id) VALUES (${ownerId})
    ON CONFLICT (owner_id) DO UPDATE SET owner_id = profiles.owner_id
    RETURNING timezone, daily_new_limit, daily_goal, version, scheduler, scheduler_params`;
  return created;
}

/** First effective ratings since the start of the user's local day. */
export async function newLearnedToday(tx: Tx, tz: string, now: Date): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()} AND was_new AND reviewed_at >= ${startOfLocalDay(now, tz)}`;
  return n;
}

export type OpenSession = {
  id: string;
  status: "active" | "paused";
  kind: "daily" | "custom";
  targetCount: number;
  createdAt: Date;
  pending: number;
  rated: number;
  skipped: number;
  total: number;
};

export async function getOpenSession(tx: Tx): Promise<OpenSession | null> {
  const [row] = await tx<OpenSession[]>`
    SELECT s.id, s.status, s.kind, s.target_count, s.created_at,
      count(*) FILTER (WHERE i.status = 'pending') AS pending,
      count(*) FILTER (WHERE i.status = 'rated') AS rated,
      count(*) FILTER (WHERE i.status = 'skipped') AS skipped,
      count(i.id) AS total
    FROM practice_sessions s LEFT JOIN practice_session_items i ON i.session_id = s.id
    WHERE ${tx.owner("s")} AND s.status IN ('active', 'paused')
    GROUP BY s.id, s.status, s.kind, s.target_count, s.created_at`;
  return row ?? null;
}

export type TodayOverview = {
  timezone: string;
  now: Date;
  openSession: OpenSession | null;
  dueCount: number;
  newTotal: number;
  newAvailableToday: number;
  newLearnedToday: number;
  dailyNewLimit: number;
  activeTotal: number;
  reviewedToday: number;
  nextDueAt: Date | null;
  /** Not due yet, but due before the local day ends (e.g. rated 不会 a few minutes ago). */
  laterToday: number;
  recentTopics: { id: string; name: string; dueCount: number }[];
  recentKnowledge: { id: string; title: string; summary: string }[];
};

export async function getTodayOverview(tx: Tx, ownerId: string): Promise<TodayOverview> {
  const profile = await getProfile(tx, ownerId);
  const tz = profile.timezone || DEFAULT_TIMEZONE;
  const now = tx.now;
  const dayStart = startOfLocalDay(now, tz);
  const [openSession, [counts], learned, recentTopics, recentKnowledge] = await Promise.all([
    getOpenSession(tx),
    tx<{ dueCount: number; newTotal: number; activeTotal: number; nextDueAt: Date | null; laterToday: number; reviewedToday: number }[]>`
      SELECT
        count(*) FILTER (WHERE rs.due_at <= ${now}) AS due_count,
        count(*) FILTER (WHERE rs.due_at > ${now} AND rs.due_at < ${startOfNextLocalDay(now, tz)}) AS later_today,
        count(*) FILTER (WHERE rs.question_id IS NULL OR rs.due_at IS NULL) AS new_total,
        count(*) AS active_total,
        min(rs.due_at) FILTER (WHERE rs.due_at > ${now}) AS next_due_at,
        (SELECT count(*) FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${dayStart}) AS reviewed_today
      FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${tx.owner("q")} AND q.archived_at IS NULL`,
    newLearnedToday(tx, tz, now),
    tx<{ id: string; name: string; dueCount: number }[]>`
      SELECT t.id, t.name,
        (SELECT count(*) FROM questions q2 JOIN review_states rs2 ON rs2.question_id = q2.id
         WHERE q2.topic_id = t.id AND q2.archived_at IS NULL AND rs2.due_at <= ${now}) AS due_count
      FROM topics t
      JOIN (
        SELECT q.topic_id, max(l.reviewed_at) AS last_at
        FROM review_logs l JOIN questions q ON q.id = l.question_id
        WHERE ${tx.owner("l")} AND q.topic_id IS NOT NULL
        GROUP BY q.topic_id
      ) r ON r.topic_id = t.id
      WHERE ${tx.owner("t")}
      ORDER BY r.last_at DESC LIMIT 4`,
    tx<{ id: string; title: string; summary: string }[]>`
      SELECT id, title, substr(summary, 1, 120) AS summary FROM knowledge_items
      WHERE ${tx.owner()} AND archived_at IS NULL AND last_viewed_at IS NOT NULL
      ORDER BY last_viewed_at DESC LIMIT 4`,
  ]);
  const remainingNew = Math.max(0, profile.dailyNewLimit - learned);
  return {
    timezone: tz,
    now,
    openSession,
    dueCount: counts.dueCount,
    newTotal: counts.newTotal,
    newAvailableToday: Math.min(counts.newTotal, remainingNew),
    newLearnedToday: learned,
    dailyNewLimit: profile.dailyNewLimit,
    activeTotal: counts.activeTotal,
    reviewedToday: counts.reviewedToday,
    nextDueAt: counts.nextDueAt,
    laterToday: counts.laterToday,
    recentTopics,
    recentKnowledge,
  };
}

/**
 * Daily queue (GOAL §8.2): due questions by due_at, then new questions by creation time,
 * limited by the remaining daily new quota. Never padded or repeated.
 */
export async function buildDailyQueue(tx: Tx, ownerId: string, size: number, types?: QuestionType[]): Promise<string[]> {
  const profile = await getProfile(tx, ownerId);
  const now = tx.now;
  const typeFilter = types?.length ? tx`AND q.type IN ${tx.in(types)}` : tx``;
  const due = await tx<{ id: string }[]>`
    SELECT q.id FROM questions q JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.due_at <= ${now} ${typeFilter}
    ORDER BY rs.due_at, q.id LIMIT ${size}`;
  const remaining = size - due.length;
  if (remaining <= 0) return due.map((r) => r.id);
  const learned = await newLearnedToday(tx, profile.timezone, now);
  const quota = Math.min(remaining, Math.max(0, profile.dailyNewLimit - learned));
  if (quota === 0) return due.map((r) => r.id);
  const fresh = await tx<{ id: string }[]>`
    SELECT q.id FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND (rs.question_id IS NULL OR rs.due_at IS NULL) ${typeFilter}
    ORDER BY q.created_at, q.id LIMIT ${quota}`;
  return [...due, ...fresh].map((r) => r.id);
}

/** Filtered practice: any non-archived matching question; due first, then new, then the rest. */
export async function buildCustomQueue(tx: Tx, filters: Omit<QuestionFilters, "page" | "sort">, size: number) {
  const active = { ...filters, status: "active" as const };
  let partial = false;
  const plan = filters.q ? await planSearch(tx, filters.q) : undefined;
  if (plan && plan.terms.length > 1) {
    const exact = await tx`SELECT q.id FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id WHERE ${questionWhere(tx, active, { plan })} LIMIT 1`;
    partial = exact.length === 0;
  }
  const where = questionWhere(tx, active, { partial, plan });
  const rows = await tx<{ id: string }[]>`
    SELECT q.id FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE ${where}
    ORDER BY
      CASE WHEN rs.due_at <= ${tx.now} THEN 0 WHEN rs.due_at IS NULL THEN 1 ELSE 2 END,
      rs.due_at NULLS LAST, q.created_at, q.id
    LIMIT ${size}`;
  return rows.map((r) => r.id);
}

export type PracticeOrder = "weak" | "random";

function practiceWhere(tx: Tx, f: PracticeFilters) {
  const conds = [tx.owner("q"), tx`q.archived_at IS NULL`];
  if (f.types?.length) conds.push(tx`q.type IN ${tx.in(f.types)}`);
  if (f.topicIds?.length) conds.push(inTopicTree(tx, "q.topic_id", f.topicIds));
  if (f.tagIds?.length) conds.push(tx`EXISTS (SELECT 1 FROM question_tags qt WHERE qt.question_id = q.id AND qt.tag_id IN ${tx.in(f.tagIds)})`);
  if (f.difficulty?.length) conds.push(tx`q.difficulty IN ${tx.in(f.difficulty)}`);
  if (f.starred) conds.push(tx`q.starred_at IS NOT NULL`);
  if (f.wrong) conds.push(tx`EXISTS (SELECT 1 FROM wrong_book w WHERE w.question_id = q.id AND w.resolved_at IS NULL)`);
  return tx.join(conds, " AND ");
}

/**
 * Free practice (not limited to what is due): any active question matching the filters (types,
 * topic with its subtopics, tag, difficulty, starred, wrong-answer book). "weak" takes due
 * questions first, then ones last rated 不会, new ones, 模糊, and the rest — random within each
 * group; "random" ignores the schedule. Ratings still update the review schedule.
 */
export async function buildPracticeQueue(tx: Tx, input: PracticeFilters & { size: number; order: PracticeOrder }) {
  const order =
    input.order === "weak"
      ? tx`CASE WHEN rs.due_at <= ${tx.now} THEN 0 WHEN rs.last_rating = 'again' THEN 1 WHEN rs.due_at IS NULL THEN 2 WHEN rs.last_rating = 'hard' THEN 3 ELSE 4 END, random()`
      : tx`random()`;
  const rows = await tx<{ id: string }[]>`
    SELECT q.id FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE ${practiceWhere(tx, input)}
    ORDER BY ${order}
    LIMIT ${Math.min(input.size, PRACTICE_MAX)}`;
  return rows.map((r) => r.id);
}

/** How many questions free practice can draw from with these filters. */
export async function practicePoolSize(tx: Tx, f: PracticeFilters): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM questions q WHERE ${practiceWhere(tx, f)}`;
  return Number(n);
}

export async function listPracticePresets(tx: Tx, ownerId: string): Promise<PracticePreset[]> {
  await getProfile(tx, ownerId);
  const [row] = await tx<{ practicePresets: unknown }[]>`SELECT practice_presets FROM profiles WHERE ${tx.owner()}`;
  return storedPresets.parse(typeof row?.practicePresets === "string" ? JSON.parse(row.practicePresets) : (row?.practicePresets ?? []));
}

/** Saves a setup under a name; the same name (any case) replaces the earlier one. */
export async function savePracticePreset(tx: Tx, ownerId: string, name: string, config: PracticeConfig): Promise<PracticePreset[]> {
  const list = await listPracticePresets(tx, ownerId);
  const same = list.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!same && list.length >= PRESETS_MAX) throw new ActionFailure("VALIDATION", `最多保存 ${PRESETS_MAX} 个练习组合，请先删除不用的。`);
  const next = same ? list.map((p) => (p === same ? { ...p, name, config } : p)) : [...list, { id: randomUUID(), name, config }];
  await tx`UPDATE profiles SET practice_presets = ${tx.json(next)}, updated_at = ${tx.now} WHERE ${tx.owner()}`;
  return next;
}

export async function deletePracticePreset(tx: Tx, ownerId: string, id: string): Promise<PracticePreset[]> {
  const next = (await listPracticePresets(tx, ownerId)).filter((p) => p.id !== id);
  await tx`UPDATE profiles SET practice_presets = ${tx.json(next)}, updated_at = ${tx.now} WHERE ${tx.owner()}`;
  return next;
}

/** Active questions per type (free practice shows how many of each it can draw from). */
export async function questionTypeCounts(tx: Tx): Promise<Partial<Record<QuestionType, number>>> {
  const rows = await tx<{ type: QuestionType; n: number }[]>`
    SELECT type, count(*) AS n FROM questions WHERE ${tx.owner()} AND archived_at IS NULL GROUP BY type`;
  return Object.fromEntries(rows.map((r) => [r.type, Number(r.n)]));
}

export type StartResult = { sessionId: string; count: number };

export async function createSession(
  tx: Tx,
  ownerId: string,
  kind: "daily" | "custom",
  questionIds: string[],
  filterSnapshot: Record<string, unknown>,
): Promise<StartResult> {
  const open = await getOpenSession(tx);
  if (open) {
    throw new ActionFailure("CONFLICT", "你有一次未结束的练习。可以继续上次，或结束它后新建。", { openSessionId: open.id });
  }
  if (questionIds.length === 0) {
    throw new ActionFailure("NOT_FOUND", "当前没有需要练习的题目。");
  }
  const [session] = await tx<{ id: string }[]>`
    INSERT INTO practice_sessions (owner_id, kind, target_count, filter_snapshot, created_at, updated_at)
    VALUES (${ownerId}, ${kind}, ${questionIds.length}, ${tx.json(JSON.parse(JSON.stringify(filterSnapshot)))}, ${tx.now}, ${tx.now})
    RETURNING id`;
  const orders = await optionOrders(tx, questionIds, session.id);
  await tx`
    INSERT INTO practice_session_items ${tx.values(
      questionIds.map((questionId, i) => ({
        ownerId,
        sessionId: session.id,
        questionId,
        position: i + 1,
        optionOrder: orders.has(questionId) ? tx.json(orders.get(questionId)) : null,
      })),
    )}`;
  return { sessionId: session.id, count: questionIds.length };
}

/**
 * A fresh option order per attempt for choice questions, so answers are not memorized by position.
 * Questions that keep their authored order (keepsOptionOrder) are not shuffled.
 */
export async function optionOrders(tx: Tx, questionIds: string[], seed: string) {
  const rows = questionIds.length
    ? await tx<{ id: string; options: ChoiceOption[] | null; answerKey: AnswerKey | null }[]>`
        SELECT id, options, answer_key FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(questionIds)} AND type IN ('single', 'multiple', 'ordering')`
    : [];
  return new Map(
    rows
      .filter((r) => r.options?.length && !keepsOptionOrder(r.options, r.answerKey))
      .map((r) => {
        const ids = r.options!.map((o) => o.id);
        let order = shuffled(ids, `${seed}:${r.id}`);
        // 排序题: never start in the right order (that would answer it).
        const right = r.answerKey && "order" in r.answerKey ? r.answerKey.order : null;
        if (right && order.every((id, i) => id === right[i])) order = [...order.slice(1), order[0]];
        return [r.id, order];
      }),
  );
}

/**
 * Options in the stored per-attempt order (unknown or new ids keep their place at the end), or as
 * authored when the question now keeps its order.
 */
export function orderOptions(options: ChoiceOption[] | null, order: string[] | null, key?: AnswerKey | null): ChoiceOption[] | null {
  if (!options) return null;
  if (!order?.length || (key !== undefined && keepsOptionOrder(options, key))) return options;
  const pos = new Map(order.map((id, i) => [id, i]));
  return [...options].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
}

/** Ends the open session (if any) so a new one can start. */
export async function endOpenSession(tx: Tx) {
  await tx`
    UPDATE practice_sessions SET
      status = CASE WHEN EXISTS (
          SELECT 1 FROM practice_session_items i WHERE i.session_id = practice_sessions.id AND i.status = 'rated'
        ) THEN 'completed' ELSE 'abandoned' END,
      ended_at = ${tx.now}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND status IN ('active', 'paused')`;
}

export type SessionItemView = {
  id: string;
  position: number;
  status: "pending" | "rated" | "skipped" | "unavailable";
  rating: Rating | null;
  questionId: string;
  type: QuestionType;
  /** Choice options in this attempt's (shuffled) order. */
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  /** The answer given in this session (objective types are graded on submission). */
  response: Response | null;
  isCorrect: boolean | null;
  score: number | null;
  aiFeedback: AiFeedback | null;
  /** AI analysis of a wrong answer. */
  aiReview: AiReview | null;
  topicId: string | null;
  prompt: string;
  title?: string;
  keyPointsMd: string;
  answerMd: string;
  pitfallsMd: string;
  personalAnswerMd: string;
  questionVersion: number;
  difficulty: "easy" | "medium" | "hard";
  topicName: string | null;
  topicColor: LabelColor | null;
  /** Option ids as authored (choice questions); `options` are in this attempt's order. */
  authoredOrder: string[] | null;
  stateVersion: number;
  lastRating: Rating | null;
  reviewCount: number;
  familiarStreak: number;
  isNew: boolean;
  knowledge: { id: string; title: string }[];
  /** My note on the question (see questions/notes.ts). */
  note: string;
  tags: Tag[];
  /** Interval each rating would schedule now, under the user's scheduler settings. */
  previews: Record<Rating, number>;
  /** When it comes back, once rated in this page (the summary shows it). */
  nextDueAt?: Date;
  /** Coding: this session's submissions, newest first. */
  submissions?: CodeSubmissionView[];
  /**
   * Coding: how many test cases practice judges (the first 60 %, public samples first) and how many
   * there are. The cases themselves are fetched when an answer is judged in the browser (a question
   * can have a thousand): see practiceCasesAction.
   */
  caseCount?: number;
  caseTotal?: number;
};

export type SessionView = {
  id: string;
  kind: "daily" | "custom";
  status: "active" | "paused" | "completed" | "abandoned";
  createdAt: Date;
  endedAt: Date | null;
  /** Time spent in the session so far (counted on the device, saved with each step). */
  elapsedMs: number;
  /** 背题模式: every answer is shown at once; the learner only rates how well they knew it. */
  recite: boolean;
  items: SessionItemView[];
};

async function completeIfFinished(tx: Tx, sessionId: string): Promise<boolean> {
  const res = await tx`
    UPDATE practice_sessions SET status = 'completed', ended_at = ${tx.now}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${sessionId} AND status IN ('active', 'paused')
      AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE session_id = ${sessionId} AND status = 'pending')`;
  return res.count > 0;
}

/**
 * Loads a session for the practice page. Opening a paused session resumes it.
 */
export async function openSessionView(tx: Tx, sessionId: string): Promise<SessionView | null> {
  const [row] = await tx<(Omit<SessionView, "items" | "recite"> & { filterSnapshot: { recite?: boolean } | null })[]>`
    SELECT id, kind, status, created_at, ended_at, elapsed_ms, filter_snapshot FROM practice_sessions
    WHERE ${tx.owner()} AND id = ${sessionId}${tx.forUpdate()}`;
  if (!row) return null;
  const { filterSnapshot, ...rest } = row;
  const session = { ...rest, recite: filterSnapshot?.recite === true };
  if (session.status === "active" || session.status === "paused") {
    await tx`
      UPDATE practice_session_items SET status = 'unavailable', updated_at = ${tx.now}
      WHERE ${tx.owner()} AND session_id = ${sessionId} AND status = 'pending'
        AND question_id IN (SELECT id FROM questions WHERE ${tx.owner()} AND archived_at IS NOT NULL)`;
    if (await completeIfFinished(tx, sessionId)) {
      session.status = "completed";
    } else if (session.status === "paused") {
      await tx`UPDATE practice_sessions SET status = 'active', updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${sessionId}`;
      session.status = "active";
    }
  }
  const rows = await tx<(SessionItemView & ReviewState & { optionOrder: string[] | null })[]>`
    SELECT i.id, i.position, i.status, i.rating, q.id AS question_id, q.type, q.options, q.answer_key, i.option_order,
      i.response, i.is_correct, i.score, i.ai_feedback, i.ai_review, q.topic_id, q.title, q.prompt, q.key_points_md, q.answer_md,
      q.pitfalls_md, q.personal_answer_md, q.version AS question_version, q.difficulty, t.name AS topic_name, t.color AS topic_color,
      COALESCE(rs.version, 0) AS state_version, rs.last_rating, COALESCE(rs.review_count, 0) AS review_count,
      COALESCE(rs.familiar_streak, 0) AS familiar_streak, (rs.due_at IS NULL) AS is_new,
      rs.last_reviewed_at, rs.due_at, rs.stability, rs.memory_difficulty
    FROM practice_session_items i
    JOIN questions q ON q.id = i.question_id
    LEFT JOIN topics t ON t.id = q.topic_id
    LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("i")} AND i.session_id = ${sessionId}
    ORDER BY i.position`;
  const config = await loadSchedulerConfig(tx);
  const items: SessionItemView[] = rows.map(({ lastReviewedAt, dueAt, stability, memoryDifficulty, optionOrder, ...item }) => {
    // The authored order: answers revealed after grading return to it, matching the explanation's letters.
    item.authoredOrder = item.options?.map((o) => o.id) ?? null;
    item.options = orderOptions(item.options, optionOrder, item.answerKey);
    const state: ReviewState | null = item.isNew
      ? null
      : { lastRating: item.lastRating, familiarStreak: item.familiarStreak, reviewCount: item.reviewCount, lastReviewedAt, dueAt, stability, memoryDifficulty };
    const preview = (r: Rating) => applyRating(state, r, tx.now, config).intervalSeconds;
    return { ...item, previews: { again: preview("again"), hard: preview("hard"), good: preview("good") } };
  });
  const links = items.length
    ? await tx<{ questionId: string; id: string; title: string }[]>`
        SELECT qk.question_id, k.id, k.title
        FROM question_knowledge qk JOIN knowledge_items k ON k.id = qk.knowledge_id
        WHERE ${tx.owner("qk")} AND qk.question_id IN ${tx.in(items.map((i) => i.questionId))} AND k.archived_at IS NULL
        ORDER BY qk.created_at`
    : [];
  const [notes, tags] = await Promise.all([questionNotes(tx, items.map((i) => i.questionId)), questionTags(tx, items.map((i) => i.questionId))]);
  for (const item of items) {
    item.tags = tags.get(item.questionId) ?? [];
    item.knowledge = links.filter((l) => l.questionId === item.questionId).map(({ id, title }) => ({ id, title }));
    item.note = notes.get(item.questionId)?.bodyMd ?? "";
  }
  const coding = items.filter((i) => i.type === "coding");
  const submissions = await itemSubmissions(tx, coding.map((i) => i.id));
  const totals = await questionCaseTotals(tx, coding.map((i) => i.questionId));
  for (const item of coding) {
    item.submissions = submissions.get(item.id) ?? [];
    item.caseTotal = totals.get(item.questionId) ?? 0;
    item.caseCount = practiceCaseCount(item.caseTotal);
  }
  return { ...session, items };
}

export type RateResult = {
  itemId: string;
  rating: Rating;
  nextDueAt: Date;
  stateVersion: number;
  sessionCompleted: boolean;
  replayed: boolean;
};

type LogRow = { rating: Rating; nextDueAt: Date; sessionItemId: string | null };

/**
 * Records one self-rating atomically (GOAL §8.3): checks ownership, session/item state and the
 * review-state version, writes the log, updates the schedule and session progress. Retrying the
 * same requestId returns the original outcome without writing again.
 */
export async function rateItem(
  tx: Tx,
  ownerId: string,
  input: { sessionId: string; itemId: string; rating: Rating; requestId: string; expectedStateVersion: number; elapsedMs?: number },
): Promise<RateResult> {
  if (input.elapsedMs !== undefined) await recordElapsed(tx, input.sessionId, input.elapsedMs);
  // Lock the item first: concurrent submissions for the same item serialize here.
  const [item] = await tx<{ id: string; status: string; questionId: string; sessionStatus: string }[]>`
    SELECT i.id, i.status, i.question_id, s.status AS session_status
    FROM practice_session_items i JOIN practice_sessions s ON s.id = i.session_id
    WHERE ${tx.owner("i")} AND i.id = ${input.itemId} AND i.session_id = ${input.sessionId}${tx.forUpdate("i")}`;
  if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");

  const [prior] = await tx<LogRow[]>`
    SELECT rating, next_due_at, session_item_id FROM review_logs WHERE ${tx.owner()} AND request_id = ${input.requestId}`;
  if (prior) {
    if (prior.sessionItemId !== input.itemId) throw new ActionFailure("CONFLICT", "请求标识重复，请刷新页面。");
    const [state] = await tx<{ version: number }[]>`
      SELECT version FROM review_states WHERE ${tx.owner()} AND question_id = ${item.questionId}`;
    const [s] = await tx<{ status: string }[]>`SELECT status FROM practice_sessions WHERE ${tx.owner()} AND id = ${input.sessionId}`;
    return {
      itemId: input.itemId,
      rating: prior.rating,
      nextDueAt: prior.nextDueAt,
      stateVersion: state?.version ?? 0,
      sessionCompleted: s.status === "completed",
      replayed: true,
    };
  }

  if (item.sessionStatus !== "active" && item.sessionStatus !== "paused") {
    throw new ActionFailure("CONFLICT", "这次练习已经结束，自评未保存。", { reason: "SESSION_CLOSED" });
  }
  if (item.status === "rated") throw new ActionFailure("CONFLICT", "这道题在本次练习中已经自评过。", { reason: "ALREADY_RATED" });
  if (item.status !== "pending") throw new ActionFailure("CONFLICT", "这道题已跳过或不可用。", { reason: "NOT_PENDING" });

  const [question] = await tx<{ archivedAt: Date | null }[]>`
    SELECT archived_at FROM questions WHERE ${tx.owner()} AND id = ${item.questionId}${tx.forShare()}`;
  if (!question || question.archivedAt) {
    await tx`UPDATE practice_session_items SET status = 'unavailable', updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${item.id}`;
    throw new ActionFailure("CONFLICT", "这道题已被归档，已从本次练习中移除。", { reason: "UNAVAILABLE" });
  }

  // What this rating replaces, so it can be undone shortly afterwards (undoRating).
  const [prevState] = await tx<Record<string, unknown>[]>`
    SELECT last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty
    FROM review_states WHERE ${tx.owner()} AND question_id = ${item.questionId}`;
  const [prevWrong] = await tx<Record<string, unknown>[]>`
    SELECT wrong_count, correct_streak, last_source, added_at, last_wrong_at, resolved_at FROM wrong_book
    WHERE ${tx.owner()} AND question_id = ${item.questionId}`;
  const recorded = await recordQuestionRating(tx, ownerId, {
    questionId: item.questionId,
    rating: input.rating,
    requestId: input.requestId,
    expectedStateVersion: input.expectedStateVersion,
    source: "practice",
    sessionItemId: item.id,
  });
  await tx`
    UPDATE review_logs SET undo_data = ${tx.json({ state: prevState ?? null, wrong: prevWrong ?? null })}
    WHERE ${tx.owner()} AND request_id = ${input.requestId}`;
  // Objective answers already updated the wrong-answer book when they were graded.
  const [graded] = await tx<{ isCorrect: boolean | null }[]>`
    SELECT is_correct FROM practice_session_items WHERE ${tx.owner()} AND id = ${item.id}`;
  if (graded?.isCorrect === null || graded?.isCorrect === undefined) {
    await recordAttempt(tx, ownerId, item.questionId, input.rating === "again" ? "wrong" : input.rating === "good" ? "right" : "unsure", "practice");
  }
  const now = tx.now;
  await tx`
    UPDATE practice_session_items SET status = 'rated', rating = ${input.rating}, updated_at = ${now}
    WHERE ${tx.owner()} AND id = ${item.id}`;
  await tx`
    UPDATE practice_sessions SET status = 'active', updated_at = ${now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${input.sessionId}`;
  const sessionCompleted = await completeIfFinished(tx, input.sessionId);
  return {
    itemId: item.id,
    rating: input.rating,
    nextDueAt: recorded.nextDueAt,
    stateVersion: recorded.stateVersion,
    sessionCompleted,
    replayed: false,
  };
}

/** Skipping writes no rating and does not change the schedule. Idempotent. */
export async function skipItem(tx: Tx, sessionId: string, itemId: string, elapsedMs?: number): Promise<{ sessionCompleted: boolean }> {
  if (elapsedMs !== undefined) await recordElapsed(tx, sessionId, elapsedMs);
  const [item] = await tx<{ status: string; sessionStatus: string }[]>`
    SELECT i.status, s.status AS session_status
    FROM practice_session_items i JOIN practice_sessions s ON s.id = i.session_id
    WHERE ${tx.owner("i")} AND i.id = ${itemId} AND i.session_id = ${sessionId}${tx.forUpdate("i")}`;
  if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
  if (item.status === "pending") {
    if (item.sessionStatus !== "active" && item.sessionStatus !== "paused") {
      throw new ActionFailure("CONFLICT", "这次练习已经结束。", { reason: "SESSION_CLOSED" });
    }
    await tx`UPDATE practice_session_items SET status = 'skipped', updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${itemId}`;
  } else if (item.status !== "skipped") {
    throw new ActionFailure("CONFLICT", "这道题已自评或不可用。", { reason: "NOT_PENDING" });
  }
  return { sessionCompleted: await completeIfFinished(tx, sessionId) };
}

export async function pauseSession(tx: Tx, sessionId: string, elapsedMs?: number) {
  if (elapsedMs !== undefined) await recordElapsed(tx, sessionId, elapsedMs);
  await tx`
    UPDATE practice_sessions SET status = 'paused', updated_at = ${tx.now}
    WHERE ${tx.owner()} AND id = ${sessionId} AND status = 'active'`;
}

export async function finishSession(tx: Tx, sessionId: string, elapsedMs?: number) {
  if (elapsedMs !== undefined) await recordElapsed(tx, sessionId, elapsedMs);
  await tx`
    UPDATE practice_sessions SET status = 'completed', ended_at = ${tx.now}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${sessionId} AND status IN ('active', 'paused')`;
}

/**
 * Elapsed practice time as measured on the device. Only grows, and never beyond the wall-clock
 * age of the session (a stale or tampered value cannot inflate it).
 */
export async function recordElapsed(tx: Tx, sessionId: string, elapsedMs: number) {
  const [row] = await tx<{ createdAt: Date; elapsedMs: number }[]>`
    SELECT created_at, elapsed_ms FROM practice_sessions WHERE ${tx.owner()} AND id = ${sessionId}`;
  if (!row) return;
  const ms = Math.min(Math.max(0, Math.round(elapsedMs)), tx.now.getTime() - row.createdAt.getTime() + 60_000);
  if (ms > row.elapsedMs) await tx`UPDATE practice_sessions SET elapsed_ms = ${ms} WHERE ${tx.owner()} AND id = ${sessionId}`;
}

export type AnswerResult = { correct: boolean | null; score: number | null; suggested: Rating | null; replayed: boolean; rated?: RateResult | null };

/**
 * Submits the answer to a session item. Objective questions are graded here (never trusting the
 * browser) and update the wrong-answer book; with `rate` they are also rated by the grade, with
 * no self-rating (correct → 熟悉, at least half right → 模糊, otherwise → 不会). Open answers are
 * stored for review and AI scoring. The first submitted answer counts — resubmitting returns the
 * stored grade (and, for a retried request, the rating it recorded).
 */
export async function answerItem(
  tx: Tx,
  ownerId: string,
  input: {
    sessionId: string;
    itemId: string;
    response: Response;
    elapsedMs?: number;
    judged?: { correct: boolean; score: number } | null;
    rate?: { requestId: string; expectedStateVersion: number };
  },
): Promise<AnswerResult> {
  const [item] = await tx<{ status: string; sessionStatus: string; questionId: string; type: QuestionType; answerKey: AnswerKey | null; response: Response | null; isCorrect: boolean | null; score: number | null }[]>`
    SELECT i.status, s.status AS session_status, i.question_id, q.type, q.answer_key, i.response, i.is_correct, i.score
    FROM practice_session_items i JOIN practice_sessions s ON s.id = i.session_id JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND i.id = ${input.itemId} AND i.session_id = ${input.sessionId}${tx.forUpdate("i")}`;
  if (!item) throw new ActionFailure("NOT_FOUND", "练习题项不存在。");
  if (input.elapsedMs !== undefined) await recordElapsed(tx, input.sessionId, input.elapsedMs);
  const objective = isObjective(item.type);
  const open = item.sessionStatus === "active" || item.sessionStatus === "paused";
  /** The automatic rating of an objective answer (a retried request returns the one it recorded). */
  const autoRate = async (grade: { correct: boolean | null; score: number | null }) => {
    const rating = suggestedRating(grade);
    if (!objective || !input.rate || !rating || !open) return null;
    if (item.status === "rated") {
      const [prior] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()} AND request_id = ${input.rate.requestId}`;
      if (!Number(prior.n)) return null;
    } else if (item.status !== "pending") return null;
    return rateItem(tx, ownerId, { sessionId: input.sessionId, itemId: input.itemId, rating, ...input.rate });
  };
  if (item.response && objective) {
    const g = { correct: item.isCorrect, score: item.score };
    return { ...g, suggested: suggestedRating(g), replayed: true, rated: await autoRate(g) };
  }
  if (!open) {
    throw new ActionFailure("CONFLICT", "这次练习已经结束。", { reason: "SESSION_CLOSED" });
  }
  if (item.status !== "pending") throw new ActionFailure("CONFLICT", "这道题已经完成。", { reason: "NOT_PENDING" });
  // Coding answers are graded only when a judge is configured (src/lib/judge); otherwise self-assessed.
  const grade = item.type === "coding" && input.judged ? input.judged : gradeResponse(item.type, item.answerKey, input.response);
  await tx`
    UPDATE practice_session_items SET response = ${tx.json(input.response)}, is_correct = ${grade.correct}, score = ${grade.score},
      updated_at = ${tx.now}
    WHERE ${tx.owner()} AND id = ${input.itemId}`;
  if (objective || grade.correct !== null) await recordAttempt(tx, ownerId, item.questionId, grade.correct ? "right" : "wrong", "practice");
  return { ...grade, suggested: suggestedRating(grade), replayed: false, rated: await autoRate(grade) };
}

export async function saveItemAiFeedback(tx: Tx, itemId: string, feedback: unknown) {
  await tx`UPDATE practice_session_items SET ai_feedback = ${tx.json(feedback)} WHERE ${tx.owner()} AND id = ${itemId}`;
}

/** A rating can be taken back for this long (e.g. a mis-tap), as long as nothing came after it. */
export const UNDO_WINDOW_MS = 15 * 60_000;

/**
 * Takes back the self-rating of a session item: restores the review state and the wrong-answer
 * book as they were, removes the log entry and returns the item to "pending".
 */
export async function undoRating(tx: Tx, ownerId: string, input: { sessionId: string; itemId: string }) {
  const [log] = await tx<{ id: string; questionId: string; reviewedAt: Date; undoData: { state: Record<string, unknown> | null; wrong: Record<string, unknown> | null } | null }[]>`
    SELECT l.id, l.question_id, l.reviewed_at, l.undo_data FROM review_logs l JOIN practice_session_items i ON i.id = l.session_item_id
    WHERE ${tx.owner("l")} AND l.session_item_id = ${input.itemId} AND i.session_id = ${input.sessionId}${tx.forUpdate("l")}`;
  if (!log || !log.undoData) throw new ActionFailure("NOT_FOUND", "没有可以撤销的自评。");
  if (tx.now.getTime() - log.reviewedAt.getTime() > UNDO_WINDOW_MS) throw new ActionFailure("CONFLICT", "已超过可撤销的时间。");
  const [later] = await tx`SELECT 1 FROM review_logs WHERE ${tx.owner()} AND question_id = ${log.questionId} AND reviewed_at > ${log.reviewedAt}`;
  if (later) throw new ActionFailure("CONFLICT", "这道题之后又有新的自评，不能撤销。");
  const { state, wrong } = log.undoData;
  const at = (v: unknown) => (v ? new Date(v as string) : null);
  if (state) {
    await tx`
      UPDATE review_states SET last_rating = ${state.lastRating as string | null}, familiar_streak = ${state.familiarStreak as number},
        review_count = ${state.reviewCount as number}, last_reviewed_at = ${at(state.lastReviewedAt)}, due_at = ${at(state.dueAt)},
        stability = ${(state.stability as number | null) ?? null}, memory_difficulty = ${(state.memoryDifficulty as number | null) ?? null},
        version = version + 1, updated_at = ${tx.now}
      WHERE ${tx.owner()} AND question_id = ${log.questionId}`;
  } else {
    // A first rating: the question becomes new again (the version keeps increasing).
    await tx`
      UPDATE review_states SET last_rating = NULL, familiar_streak = 0, review_count = 0, last_reviewed_at = NULL, due_at = NULL,
        stability = NULL, memory_difficulty = NULL, version = version + 1, updated_at = ${tx.now}
      WHERE ${tx.owner()} AND question_id = ${log.questionId}`;
  }
  if (wrong) {
    await tx`
      UPDATE wrong_book SET wrong_count = ${wrong.wrongCount as number}, correct_streak = ${wrong.correctStreak as number},
        last_source = ${wrong.lastSource as string}, added_at = ${at(wrong.addedAt)}, last_wrong_at = ${at(wrong.lastWrongAt)}, resolved_at = ${at(wrong.resolvedAt)}
      WHERE ${tx.owner()} AND question_id = ${log.questionId}`;
  } else {
    // Objective answers were recorded when graded, not by the rating; keep those.
    const [graded] = await tx<{ isCorrect: boolean | null }[]>`SELECT is_correct FROM practice_session_items WHERE ${tx.owner()} AND id = ${input.itemId}`;
    if (graded?.isCorrect === null || graded?.isCorrect === undefined) await tx`DELETE FROM wrong_book WHERE ${tx.owner()} AND question_id = ${log.questionId}`;
  }
  await tx`DELETE FROM review_logs WHERE ${tx.owner()} AND id = ${log.id}`;
  await tx`UPDATE practice_session_items SET status = 'pending', rating = NULL, updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${input.itemId}`;
  await tx`
    UPDATE practice_sessions SET status = 'active', ended_at = NULL, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${input.sessionId}`;
  await bumpActivity(tx, ownerId, -1, log.reviewedAt);
  const [s] = await tx<{ version: number }[]>`SELECT version FROM review_states WHERE ${tx.owner()} AND question_id = ${log.questionId}`;
  return { itemId: input.itemId, stateVersion: s?.version ?? 0 };
}
