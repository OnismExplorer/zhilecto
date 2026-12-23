import "server-only";
import { restoreFromTrash } from "@/features/trash/service";
import { createHash } from "node:crypto";
import { withUser, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { localDateKey } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";
import { isObjective, QUESTION_TYPES, type QuestionType } from "@/lib/question-types";
import { ensureTags, ensureTopic } from "@/features/taxonomy/service";
import { jsonOrNull } from "@/features/questions/service";
import type { BankQuestion } from "@/features/banks/service";
import { insertExam, submitExam } from "@/features/exams/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { aheadOf, CHALLENGE_MINUTES, CHALLENGE_SIZE, CHALLENGE_TZ, MIN_COMPARE, PAST_WEEKS, selfCompare, weekLabel, weekOf, type Mark, type Score } from "./rules";

/**
 * 每周挑战: each week (Monday, Asia/Shanghai) the same CHALLENGE_SIZE questions for everyone,
 * drawn from the official banks' auto-graded questions — from all of them (综合) or one
 * direction. One attempt per week and direction, as a CHALLENGE_MINUTES exam; the questions are
 * copied into the participant's library (wrong answers go to the 错题本 as in any exam). The
 * result is compared as "ahead of x % of this week's participants", never as a rank.
 *
 * The tables have no row policies; everything here works on the caller's own entries and on
 * counts over everyone's results, never on another person's answers.
 */

const AUTO: QuestionType[] = QUESTION_TYPES.filter((t) => isObjective(t) && t !== "output");
/** Paper order, like an exam: quick choices first. */
const ORDER: QuestionType[] = ["single", "multiple", "judge", "blank", "ordering"];

export type Track = { track: string; label: string };
const trackLabel = (track: string) => track || "综合";

export const currentWeek = (now: Date) => weekOf(localDateKey(now, CHALLENGE_TZ));
/** Attempts shown in 我的走势. */
const HISTORY = 8;

/** Directions with enough auto-graded official questions, 综合 first. */
export async function challengeTracks(tx: Tx): Promise<Track[]> {
  const rows = await tx<{ category: string; n: number }[]>`
    SELECT b.category, count(*) AS n FROM bank_questions bq JOIN banks b ON b.id = bq.bank_id
    WHERE b.official AND bq.archived_at IS NULL AND bq.type IN ${tx.in(AUTO)}
    GROUP BY b.category ORDER BY b.category`;
  const total = rows.reduce((s, r) => s + Number(r.n), 0);
  if (total < CHALLENGE_SIZE) return [];
  const named = rows.filter((r) => r.category && Number(r.n) >= CHALLENGE_SIZE).map((r) => ({ track: r.category, label: r.category }));
  return [{ track: "", label: "综合" }, ...named];
}

function pickQuestions<T extends { id: string }>(candidates: T[], week: string, track: string): T[] {
  const key = (id: string) => createHash("sha256").update(`${week}|${track}|${id}`).digest("hex");
  return candidates
    .map((c) => ({ c, k: key(c.id) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, CHALLENGE_SIZE)
    .map((x) => x.c);
}

/** The week's question ids (bank questions), made on the first visit of the week. Null: not enough questions. */
async function ensureChallenge(tx: Tx, week: string, track: string): Promise<string[] | null> {
  const [row] = await tx<{ questionIds: string }[]>`SELECT question_ids FROM weekly_challenges WHERE week = ${week} AND track = ${track}`;
  if (row) return row.questionIds.split(",");
  if (week !== currentWeek(tx.now)) return null;
  const candidates = await tx<{ id: string; type: QuestionType }[]>`
    SELECT bq.id, bq.type FROM bank_questions bq JOIN banks b ON b.id = bq.bank_id
    WHERE b.official AND bq.archived_at IS NULL AND bq.type IN ${tx.in(AUTO)} ${track ? tx`AND b.category = ${track}` : tx``}`;
  if (candidates.length < CHALLENGE_SIZE) return null;
  const picked = pickQuestions(candidates, week, track).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  // Two first visitors at once pick the same set; whichever is stored first stands.
  await tx`
    INSERT INTO weekly_challenges (week, track, question_ids, created_at) VALUES (${week}, ${track}, ${picked.map((p) => p.id).join(",")}, ${tx.now})
    ON CONFLICT (week, track) DO NOTHING`;
  const [stored] = await tx<{ questionIds: string }[]>`SELECT question_ids FROM weekly_challenges WHERE week = ${week} AND track = ${track}`;
  return stored.questionIds.split(",");
}

type Entry = { week: string; track: string; examId: string; counted: boolean; startedAt: Date; submittedAt: Date | null; correct: number | null; total: number | null; elapsedMs: number | null };

async function entries(tx: Tx, userId: string, track: string, since: string) {
  const rows = await tx<Entry[]>`
    SELECT week, track, exam_id, counted, started_at, submitted_at, correct, total, elapsed_ms FROM challenge_entries
    WHERE user_id = ${userId} AND track = ${track} AND week >= ${since} ORDER BY week DESC`;
  return rows.map((r) => ({ ...r, counted: Boolean(r.counted), correct: r.correct === null ? null : Number(r.correct), total: r.total === null ? null : Number(r.total), elapsedMs: r.elapsedMs === null ? null : Number(r.elapsedMs) }));
}

export type ChallengeResult = {
  correct: number;
  total: number;
  elapsedMs: number;
  counted: boolean;
  /** Ahead of this share of the others' results; null when too few, or a 补做. */
  ahead: number | null;
  /** Compared with this week's participants, or (too few of them) every earlier week's too. */
  scope: "week" | "all" | null;
  /** This week's participants (me included when compared). */
  participants: number;
  /** How many results the comparison used. */
  pool: number;
  /** Per question, in paper order (null when the exam was deleted). */
  marks: Mark[] | null;
};

async function othersScores(tx: Tx, userId: string, e: Entry, thisWeekOnly: boolean): Promise<Score[]> {
  const rows = await tx<{ correct: number; total: number; elapsedMs: number }[]>`
    SELECT correct, total, elapsed_ms FROM challenge_entries
    WHERE track = ${e.track} AND ${thisWeekOnly ? tx`week = ${e.week}` : tx`week <= ${e.week}`}
      AND counted = ${true} AND submitted_at IS NOT NULL AND user_id <> ${userId}`;
  return rows.map((o) => ({ correct: Number(o.correct), total: Number(o.total), elapsedMs: Number(o.elapsedMs) }));
}

async function resultOf(tx: Tx, userId: string, e: Entry): Promise<ChallengeResult> {
  const mine = { correct: e.correct ?? 0, total: e.total ?? 0, elapsedMs: e.elapsedMs ?? 0 };
  const items = await tx<{ isCorrect: boolean | null; response: unknown }[]>`
    SELECT is_correct, response FROM exam_items WHERE ${tx.owner()} AND exam_id = ${e.examId} ORDER BY position`;
  let compare: Pick<ChallengeResult, "ahead" | "scope" | "participants" | "pool"> = { ahead: null, scope: null, participants: 0, pool: 0 };
  if (e.counted) {
    const week = await othersScores(tx, userId, e, true);
    compare = { ahead: null, scope: null, participants: week.length + 1, pool: 0 };
    if (week.length + 1 >= MIN_COMPARE) compare = { ...compare, ahead: aheadOf(mine, week), scope: "week", pool: week.length };
    else {
      // Few people this week: against every result so far in this direction (shares right, then time).
      const all = await othersScores(tx, userId, e, false);
      if (all.length + 1 >= MIN_COMPARE) compare = { ...compare, ahead: aheadOf(mine, all), scope: "all", pool: all.length };
    }
  }
  return {
    ...mine,
    counted: e.counted,
    ...compare,
    marks: items.length ? items.map((i) => (i.response === null ? "blank" : i.isCorrect ? "right" : "wrong")) : null,
  };
}

/** An attempt whose time ran out while the page was closed: graded now (as the exam page would). */
async function closeExpired(tx: Tx, userId: string, e: Entry) {
  if (e.submittedAt) return false;
  const [exam] = await tx<{ status: string; deadlineAt: Date | null }[]>`SELECT status, deadline_at FROM exams WHERE ${tx.owner()} AND id = ${e.examId}`;
  if (!exam || exam.status !== "active" || !exam.deadlineAt || new Date(exam.deadlineAt) > tx.now) return false;
  await submitExam(tx, userId, e.examId, true);
  return true;
}

export type ChallengeWeek = {
  week: string;
  label: string;
  status: "open" | "active" | "done";
  examId: string | null;
  result: ChallengeResult | null;
};

export type ChallengePage = {
  tracks: Track[];
  track: Track | null;
  current: ChallengeWeek | null;
  /** 和自己比 for this week's result: against my previous attempt and my best before it. */
  self: (ReturnType<typeof selfCompare> & { previous: (Score & { label: string }) | null; best: (Score & { label: string }) | null }) | null;
  /** My finished attempts in this direction, oldest first (the last HISTORY). */
  history: (Score & { week: string; label: string; counted: boolean })[];
  /** Earlier weeks that had a challenge: done ones with their result, missed ones to 补做. */
  past: ChallengeWeek[];
};

export async function challengePage(userId: string, wanted: string): Promise<ChallengePage> {
  return withUser(userId, async (tx) => {
    const tracks = await challengeTracks(tx);
    const track = tracks.find((t) => t.track === wanted) ?? tracks[0] ?? null;
    if (!track) return { tracks, track: null, current: null, self: null, history: [], past: [] };
    const week = currentWeek(tx.now);
    const ids = await ensureChallenge(tx, week, track.track);
    const since = shiftDay(week, -7 * PAST_WEEKS);
    let mine = await entries(tx, userId, track.track, since);
    let closed = false;
    for (const e of mine) closed = (await closeExpired(tx, userId, e)) || closed;
    if (closed) mine = await entries(tx, userId, track.track, since);
    const view = async (w: string): Promise<ChallengeWeek> => {
      const e = mine.find((m) => m.week === w);
      return {
        week: w,
        label: weekLabel(w),
        status: !e ? "open" : e.submittedAt ? "done" : "active",
        examId: e?.examId ?? null,
        result: e?.submittedAt ? await resultOf(tx, userId, e) : null,
      };
    };
    const earlier = await tx<{ week: string }[]>`
      SELECT week FROM weekly_challenges WHERE track = ${track.track} AND week < ${week} AND week >= ${since} ORDER BY week DESC`;
    const done = await tx<{ week: string; correct: number; total: number; elapsedMs: number; counted: boolean }[]>`
      SELECT week, correct, total, elapsed_ms, counted FROM challenge_entries
      WHERE user_id = ${userId} AND track = ${track.track} AND submitted_at IS NOT NULL ORDER BY week DESC LIMIT ${HISTORY}`;
    const history = done
      .map((d) => ({ week: d.week, label: weekLabel(d.week), correct: Number(d.correct), total: Number(d.total), elapsedMs: Number(d.elapsedMs), counted: Boolean(d.counted) }))
      .reverse();
    const current = ids ? await view(week) : null;
    const now = history.find((h) => h.week === week);
    const before = history.filter((h) => h.week < week);
    const previous = before.at(-1) ?? null;
    const best = before.reduce<(typeof before)[number] | null>((b, h) => (!b || h.correct / h.total > b.correct / b.total || (h.correct / h.total === b.correct / b.total && h.elapsedMs < b.elapsedMs) ? h : b), null);
    return {
      tracks,
      track,
      current,
      self: now ? { ...selfCompare(now, previous, best), previous, best } : null,
      history,
      past: await Promise.all(earlier.map((r) => view(r.week))),
    };
  });
}

/** A copy of the bank question in the participant's library (an existing one is reused). */
async function libraryCopy(tx: Tx, ownerId: string, bq: BankQuestion) {
  const [mine] = await tx<{ id: string; deletedAt: Date | null }[]>`SELECT id, deleted_at FROM questions WHERE ${tx.owner()} AND origin_bank_question_id = ${bq.id}`;
  if (mine?.deletedAt) await restoreFromTrash(tx, "question", [mine.id]);
  if (mine) return mine.id;
  const topicId = await ensureTopic(tx, ownerId, bq.topicName);
  const [q] = await tx<{ id: string }[]>`
    INSERT INTO questions (owner_id, topic_id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty,
      source_note, origin_bank_question_id, origin_version, origin_local_version, created_at, updated_at)
    VALUES (${ownerId}, ${topicId}, ${bq.type}, ${bq.prompt}, ${jsonOrNull(tx, bq.options)}, ${jsonOrNull(tx, bq.answerKey)}, ${bq.keyPointsMd}, ${bq.answerMd}, ${bq.pitfallsMd}, ${bq.difficulty}, '来自每周挑战',
      ${bq.id}, ${bq.version}, 1, ${tx.now}, ${tx.now})
    RETURNING id`;
  const tagIds = await ensureTags(tx, ownerId, bq.tagNames);
  if (tagIds.length) await tx`INSERT INTO question_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, questionId: q.id, tagId })))}`;
  return q.id;
}

/**
 * Starts (or resumes) the attempt for a week: this week's counts in the comparison; an earlier
 * week's (补做) does not. Returns the exam to open.
 */
export async function startChallenge(userId: string, week: string, track: string): Promise<{ examId: string }> {
  return withUser(userId, async (tx) => {
    const now = currentWeek(tx.now);
    if (week > now || week < shiftDay(now, -7 * PAST_WEEKS)) throw new ActionFailure("VALIDATION", "这一周的挑战已经不能作答了。");
    if (!(await challengeTracks(tx)).some((t) => t.track === track)) throw new ActionFailure("NOT_FOUND", "这个方向暂时没有每周挑战。");
    const ids = await ensureChallenge(tx, week, track);
    if (!ids) throw new ActionFailure("NOT_FOUND", "这一周没有挑战题。");

    const [existing] = await tx<{ examId: string; submittedAt: Date | null; counted: boolean }[]>`
      SELECT exam_id, submitted_at, counted FROM challenge_entries WHERE week = ${week} AND track = ${track} AND user_id = ${userId}`;
    let counted = week === now;
    if (existing) {
      if (existing.submittedAt) throw new ActionFailure("CONFLICT", "这一周已经挑战过了，每周只能作答一次。");
      const [exam] = await tx<{ id: string }[]>`SELECT id FROM exams WHERE ${tx.owner()} AND id = ${existing.examId}`;
      if (exam) return { examId: exam.id };
      // The attempt's exam was deleted before submitting: a new one, no longer compared.
      await tx`DELETE FROM challenge_entries WHERE week = ${week} AND track = ${track} AND user_id = ${userId}`;
      counted = false;
    }

    const upstream = await tx<BankQuestion[]>`
      SELECT id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty, topic_name, tag_names, version
      FROM bank_questions WHERE id IN ${tx.in(ids)} AND archived_at IS NULL`;
    const ordered = ids.map((id) => upstream.find((u) => u.id === id)).filter((u): u is BankQuestion => !!u);
    if (!ordered.length) throw new ActionFailure("NOT_FOUND", "这一周的挑战题已被移除。");
    const questionIds: string[] = [];
    for (const bq of ordered) questionIds.push(await libraryCopy(tx, userId, bq));

    const title = `每周挑战 · ${weekLabel(week)} · ${trackLabel(track)}`;
    const config = examConfigSchema.parse({ title, types: AUTO, count: questionIds.length, durationMinutes: CHALLENGE_MINUTES });
    const { examId } = await insertExam(tx, userId, config, title, questionIds);
    await tx`
      INSERT INTO challenge_entries (week, track, user_id, exam_id, counted, started_at)
      VALUES (${week}, ${track}, ${userId}, ${examId}, ${counted}, ${tx.now})`;
    return { examId };
  });
}

/** For the exam page: the challenge an exam belongs to (its result page links back). */
export async function challengeOfExam(tx: Tx, examId: string) {
  if (!tx.userId) return null;
  const [e] = await tx<{ track: string }[]>`SELECT track FROM challenge_entries WHERE exam_id = ${examId} AND user_id = ${tx.userId}`;
  return e ?? null;
}

/** For Today: is there a challenge this week that I have not started in any direction? */
export async function challengeWaiting(tx: Tx, userId: string) {
  const tracks = await challengeTracks(tx);
  if (!tracks.length) return false;
  const [started] = await tx`SELECT 1 FROM challenge_entries WHERE user_id = ${userId} AND week = ${currentWeek(tx.now)}`;
  return !started;
}

export { trackLabel };
