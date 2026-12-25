import "server-only";
import type { Tx } from "@/lib/db";
import { localDateKey, startOfLocalDay } from "@/lib/time";
import type { QuestionType } from "@/lib/question-types";

/**
 * Learning overview (P1 "薄弱专题概览"). Everything is computed from the user's own self-ratings;
 * the page calls it a distribution of self-assessments, never an accuracy score.
 */
export type TopicStat = {
  topicId: string | null;
  name: string;
  questions: number;
  reviewed: number;
  due: number;
  again: number;
  hard: number;
  good: number;
  /** Share of "again"/"hard" among recent ratings (null with fewer than MIN_RATINGS ratings). */
  struggle: number | null;
};

export const WINDOW_DAYS = 30;
export const MIN_RATINGS = 3;

export async function topicStats(tx: Tx, topicIds?: string[]): Promise<TopicStat[]> {
  const since = new Date(tx.now.getTime() - WINDOW_DAYS * 86400_000);
  const only = topicIds ? tx`AND q.topic_id IN ${tx.in(topicIds)}` : tx``;
  const rows = await tx<Omit<TopicStat, "struggle">[]>`
    SELECT q.topic_id, COALESCE(t.name, '未分类') AS name,
      count(*) AS questions,
      count(*) FILTER (WHERE rs.due_at IS NOT NULL) AS reviewed,
      count(*) FILTER (WHERE rs.due_at <= ${tx.now}) AS due,
      COALESCE(sum(r.again), 0) AS again, COALESCE(sum(r.hard), 0) AS hard, COALESCE(sum(r.good), 0) AS good
    FROM questions q
    LEFT JOIN topics t ON t.id = q.topic_id
    LEFT JOIN review_states rs ON rs.question_id = q.id
    LEFT JOIN (
      SELECT question_id,
        count(*) FILTER (WHERE rating = 'again') AS again,
        count(*) FILTER (WHERE rating = 'hard') AS hard,
        count(*) FILTER (WHERE rating = 'good') AS good
      FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${since}
      GROUP BY question_id
    ) r ON r.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL ${only}
    GROUP BY q.topic_id, t.name`;
  return rows
    .map((r) => {
      const total = r.again + r.hard + r.good;
      return { ...r, struggle: total >= MIN_RATINGS ? (r.again + r.hard * 0.5) / total : null };
    })
    .sort((a, b) => (b.struggle ?? -1) - (a.struggle ?? -1) || b.due - a.due || a.name.localeCompare(b.name, "zh"));
}

export type DayActivity = { day: string; again: number; hard: number; good: number };

/** Ratings per local day for the last `days` days (oldest first, empty days included). */
export async function dailyActivity(tx: Tx, timezone: string, days = 14): Promise<DayActivity[]> {
  const start = startOfLocalDay(new Date(tx.now.getTime() - (days - 1) * 86400_000), timezone);
  const logs = await tx<{ reviewedAt: Date; rating: "again" | "hard" | "good" }[]>`
    SELECT reviewed_at, rating FROM review_logs WHERE ${tx.owner()} AND reviewed_at >= ${start}`;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const out = new Map<string, DayActivity>();
  for (let i = 0; i < days; i++) {
    const d = fmt.format(new Date(start.getTime() + i * 86400_000 + 12 * 3600_000));
    out.set(d, { day: d, again: 0, hard: 0, good: 0 });
  }
  for (const l of logs) {
    const d = out.get(fmt.format(l.reviewedAt));
    if (d) d[l.rating]++;
  }
  return [...out.values()];
}

export type HardQuestion = { id: string; prompt: string; topicName: string | null; again: number; lastRating: string | null };

/** Questions most often rated "again" recently. */
export async function hardestQuestions(tx: Tx, limit = 8): Promise<HardQuestion[]> {
  const since = new Date(tx.now.getTime() - WINDOW_DAYS * 86400_000);
  return tx<HardQuestion[]>`
    SELECT q.id, substr(COALESCE(NULLIF(q.title, ''), q.prompt), 1, 400) AS prompt, t.name AS topic_name, r.again, rs.last_rating
    FROM (
      SELECT question_id, count(*) AS again FROM review_logs
      WHERE ${tx.owner()} AND reviewed_at >= ${since} AND rating = 'again'
      GROUP BY question_id
    ) r
    JOIN questions q ON q.id = r.question_id
    LEFT JOIN topics t ON t.id = q.topic_id
    LEFT JOIN review_states rs ON rs.question_id = q.id
    WHERE q.archived_at IS NULL
    ORDER BY r.again DESC, q.updated_at DESC
    LIMIT ${limit}`;
}

export type TypeAccuracy = { type: QuestionType; answered: number; accuracy: number };

/** Automatically graded answers (practice and submitted exams) of the last `days` days, by type. */
/** Open questions (问答题) are self-assessed; one left blank in an exam scores 0 there but is no graded answer. */
export async function accuracyByType(tx: Tx, days = 30): Promise<TypeAccuracy[]> {
  const since = new Date(tx.now.getTime() - days * 86400_000);
  const rows = await tx<{ type: QuestionType; score: number }[]>`
    SELECT q.type, i.score FROM practice_session_items i JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND q.type NOT IN ('essay', 'design') AND i.score IS NOT NULL AND i.is_correct IS NOT NULL AND i.updated_at >= ${since}
    UNION ALL
    SELECT q.type, i.score FROM exam_items i JOIN exams e ON e.id = i.exam_id JOIN questions q ON q.id = i.question_id
    WHERE ${tx.owner("i")} AND e.status = 'submitted' AND e.submitted_at >= ${since} AND q.type NOT IN ('essay', 'design') AND i.score IS NOT NULL AND i.is_correct IS NOT NULL`;
  const by = new Map<QuestionType, { n: number; sum: number }>();
  for (const r of rows) {
    const b = by.get(r.type) ?? { n: 0, sum: 0 };
    b.n++;
    b.sum += Number(r.score);
    by.set(r.type, b);
  }
  return [...by].map(([type, b]) => ({ type, answered: b.n, accuracy: b.sum / b.n })).sort((a, b) => b.answered - a.answered);
}

export type ExamPoint = { id: string; title: string; submittedAt: Date; total: number; scored: number; score: number | null };

/** The last submitted exams, oldest first (for a trend). */
export async function examHistory(tx: Tx, limit = 12): Promise<ExamPoint[]> {
  const rows = await tx<{ id: string; title: string; submittedAt: Date; total: number; scored: number; scoreSum: number }[]>`
    SELECT e.id, e.title, e.submitted_at, count(i.id) AS total, count(i.score) AS scored, COALESCE(sum(i.score), 0) AS score_sum
    FROM exams e JOIN exam_items i ON i.exam_id = e.id
    WHERE ${tx.owner("e")} AND e.status = 'submitted' AND e.submitted_at IS NOT NULL
    GROUP BY e.id, e.title, e.submitted_at
    ORDER BY e.submitted_at DESC LIMIT ${limit}`;
  return rows
    .map((r) => ({ id: r.id, title: r.title, submittedAt: r.submittedAt, total: r.total, scored: r.scored, score: r.scored ? Number(r.scoreSum) / r.scored : null }))
    .reverse();
}

export type ForecastDay = { date: string; questions: number; cards: number };
export type Forecast = {
  days: ForecastDay[];
  /** Already due before today (counted in the first day). */
  overdue: number;
  /** Questions never practised, and how many may be started per day. */
  newRemaining: number;
  dailyNewLimit: number;
};

/**
 * How much review is scheduled for each of the next `span` days (user's time zone): questions and
 * knowledge cards by due date. Today includes everything overdue. New questions are not in the
 * bars (they start only as the daily new limit allows).
 */
export async function reviewForecast(tx: Tx, tz: string, dailyNewLimit: number, span = 30): Promise<Forecast> {
  const dayStart = startOfLocalDay(tx.now, tz);
  const end = new Date(dayStart.getTime() + (span + 1) * 86400_000);
  const [qs, ks, [{ n: fresh }]] = await Promise.all([
    tx<{ dueAt: Date }[]>`
      SELECT rs.due_at FROM review_states rs JOIN questions q ON q.id = rs.question_id
      WHERE ${tx.owner("rs")} AND q.archived_at IS NULL AND rs.due_at IS NOT NULL AND rs.due_at < ${end}`,
    tx<{ dueAt: Date }[]>`
      SELECT s.due_at FROM knowledge_review_states s JOIN knowledge_items k ON k.id = s.knowledge_id
      WHERE ${tx.owner("s")} AND k.archived_at IS NULL AND s.due_at IS NOT NULL AND s.due_at < ${end}`,
    tx<{ n: number }[]>`
      SELECT count(*) AS n FROM questions q LEFT JOIN review_states rs ON rs.question_id = q.id
      WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND (rs.question_id IS NULL OR rs.due_at IS NULL)`,
  ]);
  // Noon of each local day names it safely across daylight-saving changes.
  const keys = Array.from({ length: span }, (_, i) => localDateKey(new Date(dayStart.getTime() + i * 86400_000 + 12 * 3600_000), tz));
  const index = new Map(keys.map((k, i) => [k, i]));
  const days: ForecastDay[] = keys.map((date) => ({ date, questions: 0, cards: 0 }));
  let overdue = 0;
  const place = (due: Date, field: "questions" | "cards") => {
    const at = new Date(due);
    if (at < dayStart) {
      overdue++;
      days[0][field]++;
      return;
    }
    const i = index.get(localDateKey(at, tz));
    if (i !== undefined) days[i][field]++;
  };
  for (const r of qs) place(r.dueAt, "questions");
  for (const r of ks) place(r.dueAt, "cards");
  return { days, overdue, newRemaining: Number(fresh), dailyNewLimit };
}
