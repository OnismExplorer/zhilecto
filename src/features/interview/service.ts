import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import type { Rating } from "@/lib/review/scheduler";
import { recordQuestionRating } from "@/features/review/service";
import { saveAttachment } from "@/features/attachments/service";
import { inTopicTree } from "@/features/taxonomy/service";

/**
 * Mock interviews (P2): questions are asked one at a time with an optional time limit; the user
 * answers by voice (recorded in the browser, stored as a private attachment, optionally with
 * the browser's speech-to-text transcript) or in text. Afterwards each answer can be replayed
 * next to the reference answer and self-rated — that rating feeds the normal review schedule.
 */
export const startInput = z.object({
  title: z.string().trim().max(100).default(""),
  mode: z.enum(["voice", "text"]),
  count: z.coerce.number().int().min(1).max(20),
  secondsPerQuestion: z.coerce.number().int().min(30).max(1800).nullable(),
  /** Any of these topics (each with its subtopics)… */
  topics: z.array(z.uuid()).max(100).default([]),
  /** …or the topics of any of these study plans (and their subtopics). */
  plans: z.array(z.uuid()).max(20).default([]),
  starred: z.boolean().default(false),
  /** An AI interviewer asks up to two follow-ups after each answer (needs a model). */
  aiFollowups: z.boolean().default(false),
});

/** A follow-up the AI interviewer asked after an answer, with a word on that answer. */
export type Followup = { prompt: string; remark: string; answer: string; status: "pending" | "answered" | "skipped" };
/** How a question went, follow-ups included (AI, a suggestion for the self-rating). */
export type FollowupFeedback = { summary: string; strengths: string[]; gaps: string[]; suggested: Rating };
/** Follow-ups asked per question at most. */
export const FOLLOWUPS_MAX = 2;

export type InterviewAnswer = {
  id: string;
  position: number;
  status: "pending" | "answered" | "skipped";
  questionId: string;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  topicName: string | null;
  audioAttachmentId: string | null;
  transcript: string;
  durationMs: number | null;
  rating: Rating | null;
  followups: Followup[];
  aiFeedback: FollowupFeedback | null;
};

export type Interview = {
  id: string;
  title: string;
  mode: "voice" | "text";
  secondsPerQuestion: number | null;
  aiFollowups: boolean;
  status: "active" | "completed" | "abandoned";
  createdAt: Date;
  endedAt: Date | null;
  answers: InterviewAnswer[];
};

export async function startInterview(tx: Tx, ownerId: string, input: z.output<typeof startInput>) {
  // The chosen topics and plans together make the scope (nothing chosen: every topic).
  const scope = [
    ...(input.topics.length ? [inTopicTree(tx, "q.topic_id", input.topics)] : []),
    ...(input.plans.length ? [inTopicTree(tx, "q.topic_id", tx`SELECT topic_id FROM study_plan_topics WHERE ${tx.owner()} AND plan_id IN ${tx.in(input.plans)}`)] : []),
  ];
  const topic = scope.length ? tx`AND (${tx.join(scope, " OR ")})` : tx``;
  const starred = input.starred ? tx`AND q.starred_at IS NOT NULL` : tx``;
  // A random draw from the matching open questions (answered aloud), like an interviewer would.
  const picks = await tx<{ id: string }[]>`
    SELECT q.id FROM questions q WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND q.type IN ('essay', 'coding', 'design') ${topic} ${starred}
    ORDER BY random() LIMIT ${input.count}`;
  if (!picks.length) throw new ActionFailure("NOT_FOUND", "没有符合条件的问答题或编程题（模拟面试不抽选择、判断与填空题）。");
  const title = input.title || `模拟面试 · ${new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai" }).format(tx.now)}`;
  const [s] = await tx<{ id: string }[]>`
    INSERT INTO interview_sessions (owner_id, title, mode, seconds_per_question, ai_followups, created_at)
    VALUES (${ownerId}, ${title.slice(0, 100)}, ${input.mode}, ${input.secondsPerQuestion}, ${input.aiFollowups}, ${tx.now}) RETURNING id`;
  await tx`
    INSERT INTO interview_answers ${tx.values(picks.map((p, i) => ({ ownerId, sessionId: s.id, questionId: p.id, position: i + 1 })))}`;
  return s;
}

export async function listInterviews(tx: Tx) {
  return tx<{ id: string; title: string; mode: string; status: string; createdAt: Date; total: number; answered: number; rated: number }[]>`
    SELECT s.id, s.title, s.mode, s.status, s.created_at,
      count(a.id) AS total, count(a.id) FILTER (WHERE a.status = 'answered') AS answered,
      count(a.id) FILTER (WHERE a.rating IS NOT NULL) AS rated
    FROM interview_sessions s LEFT JOIN interview_answers a ON a.session_id = s.id
    WHERE ${tx.owner("s")}
    GROUP BY s.id, s.title, s.mode, s.status, s.created_at
    ORDER BY s.created_at DESC LIMIT 50`;
}

export async function getInterview(tx: Tx, id: string): Promise<Interview | null> {
  const [s] = await tx<Omit<Interview, "answers">[]>`
    SELECT id, title, mode, seconds_per_question, ai_followups, status, created_at, ended_at FROM interview_sessions WHERE ${tx.owner()} AND id = ${id}`;
  if (!s) return null;
  const answers = await tx<InterviewAnswer[]>`
    SELECT a.id, a.position, a.status, a.question_id, q.prompt, q.key_points_md, q.answer_md, t.name AS topic_name,
      a.audio_attachment_id, a.transcript, a.duration_ms, a.rating, a.followups, a.ai_feedback
    FROM interview_answers a JOIN questions q ON q.id = a.question_id LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("a")} AND a.session_id = ${id} ORDER BY a.position`;
  return { ...s, answers };
}

async function activeAnswer(tx: Tx, sessionId: string, answerId: string) {
  const [row] = await tx<{ status: string; sessionStatus: string; audioAttachmentId: string | null }[]>`
    SELECT a.status, s.status AS session_status, a.audio_attachment_id
    FROM interview_answers a JOIN interview_sessions s ON s.id = a.session_id
    WHERE ${tx.owner("a")} AND a.id = ${answerId} AND a.session_id = ${sessionId}${tx.forUpdate("a")}`;
  if (!row) throw new ActionFailure("NOT_FOUND", "面试题不存在。");
  if (row.sessionStatus !== "active") throw new ActionFailure("CONFLICT", "这场面试已经结束。");
  return row;
}

/** Saves (or replaces) an answer: optional recording, transcript and duration. */
export async function saveAnswer(
  tx: Tx,
  ownerId: string,
  input: { sessionId: string; answerId: string; transcript: string; durationMs: number | null; audio: Uint8Array | null },
) {
  const prev = await activeAnswer(tx, input.sessionId, input.answerId);
  let audioId = prev.audioAttachmentId;
  if (input.audio?.byteLength) {
    audioId = (await saveAttachment(tx, ownerId, input.audio, `面试录音 ${input.answerId.slice(0, 8)}`, ["audio"])).id;
  }
  await tx`
    UPDATE interview_answers SET status = 'answered', transcript = ${input.transcript.slice(0, 20000)}, duration_ms = ${input.durationMs},
      audio_attachment_id = ${audioId}, answered_at = ${tx.now}
    WHERE ${tx.owner()} AND id = ${input.answerId}`;
}

/**
 * The question, the answer and its follow-ups so far, for the AI interviewer (an answered
 * question of an active interview).
 */
export async function followupContext(tx: Tx, sessionId: string, answerId: string) {
  const [row] = await tx<{ status: string; sessionStatus: string; aiFollowups: boolean; prompt: string; keyPointsMd: string; answerMd: string; transcript: string; followups: Followup[]; aiFeedback: FollowupFeedback | null }[]>`
    SELECT a.status, s.status AS session_status, s.ai_followups, q.prompt, q.key_points_md, q.answer_md, a.transcript, a.followups, a.ai_feedback
    FROM interview_answers a JOIN interview_sessions s ON s.id = a.session_id JOIN questions q ON q.id = a.question_id
    WHERE ${tx.owner("a")} AND a.id = ${answerId} AND a.session_id = ${sessionId}`;
  if (!row) throw new ActionFailure("NOT_FOUND", "面试题不存在。");
  if (row.sessionStatus !== "active") throw new ActionFailure("CONFLICT", "这场面试已经结束。");
  if (!row.aiFollowups) throw new ActionFailure("CONFLICT", "这场面试没有开启 AI 追问。");
  if (row.status !== "answered") throw new ActionFailure("CONFLICT", "请先回答这道题。");
  return row;
}

/** Adds the follow-up the interviewer asks next (none past the limit, nor while one is open). */
export async function addFollowup(tx: Tx, sessionId: string, answerId: string, f: { prompt: string; remark: string }) {
  const ctx = await followupContext(tx, sessionId, answerId);
  if (ctx.followups.length >= FOLLOWUPS_MAX || ctx.followups.some((x) => x.status === "pending")) return ctx.followups;
  const next: Followup[] = [...ctx.followups, { prompt: f.prompt.slice(0, 500), remark: f.remark.slice(0, 300), answer: "", status: "pending" }];
  await tx`UPDATE interview_answers SET followups = ${tx.json(next)} WHERE ${tx.owner()} AND id = ${answerId}`;
  return next;
}

/** The answer to the open follow-up (or skipping it). */
export async function answerFollowup(tx: Tx, sessionId: string, answerId: string, text: string | null) {
  const ctx = await followupContext(tx, sessionId, answerId);
  const i = ctx.followups.findIndex((x) => x.status === "pending");
  if (i < 0) throw new ActionFailure("CONFLICT", "没有待回答的追问。");
  const next = ctx.followups.map((x, j) => (j === i ? { ...x, answer: (text ?? "").slice(0, 10000), status: text?.trim() ? ("answered" as const) : ("skipped" as const) } : x));
  await tx`UPDATE interview_answers SET followups = ${tx.json(next)} WHERE ${tx.owner()} AND id = ${answerId}`;
  return next;
}

export async function setFollowupFeedback(tx: Tx, answerId: string, feedback: FollowupFeedback) {
  await tx`UPDATE interview_answers SET ai_feedback = ${tx.json(feedback)} WHERE ${tx.owner()} AND id = ${answerId}`;
}

export async function skipAnswer(tx: Tx, sessionId: string, answerId: string) {
  await activeAnswer(tx, sessionId, answerId);
  await tx`UPDATE interview_answers SET status = 'skipped' WHERE ${tx.owner()} AND id = ${answerId} AND status = 'pending'`;
}

export async function finishInterview(tx: Tx, id: string) {
  await tx`
    UPDATE interview_sessions SET status = 'completed', ended_at = ${tx.now} WHERE ${tx.owner()} AND id = ${id} AND status = 'active'`;
}

/** Self-rating after the interview; it is recorded in the question's review history (source=interview). */
export async function rateAnswer(tx: Tx, ownerId: string, input: { answerId: string; rating: Rating; requestId: string }) {
  const [a] = await tx<{ questionId: string; rating: Rating | null; sessionStatus: string }[]>`
    SELECT a.question_id, a.rating, s.status AS session_status
    FROM interview_answers a JOIN interview_sessions s ON s.id = a.session_id
    WHERE ${tx.owner("a")} AND a.id = ${input.answerId}${tx.forUpdate("a")}`;
  if (!a) throw new ActionFailure("NOT_FOUND", "面试题不存在。");
  if (a.sessionStatus === "active") throw new ActionFailure("CONFLICT", "请先结束面试，再回放并自评。");
  if (a.rating) return { rating: a.rating, replayed: true };
  const [q] = await tx<{ archivedAt: Date | null }[]>`SELECT archived_at FROM questions WHERE ${tx.owner()} AND id = ${a.questionId}`;
  if (!q || q.archivedAt) throw new ActionFailure("CONFLICT", "题目已归档，不再记录自评。");
  const [state] = await tx<{ version: number }[]>`
    SELECT version FROM review_states WHERE ${tx.owner()} AND question_id = ${a.questionId}${tx.forUpdate()}`;
  await recordQuestionRating(tx, ownerId, {
    questionId: a.questionId,
    rating: input.rating,
    requestId: input.requestId,
    expectedStateVersion: state?.version ?? 0,
    source: "interview",
  });
  await tx`UPDATE interview_answers SET rating = ${input.rating}, rated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${input.answerId}`;
  return { rating: input.rating, replayed: false };
}

/** Deletes an interview and its recordings. */
export async function deleteInterview(tx: Tx, id: string) {
  const audio = await tx<{ id: string }[]>`
    SELECT audio_attachment_id AS id FROM interview_answers WHERE ${tx.owner()} AND session_id = ${id} AND audio_attachment_id IS NOT NULL`;
  await tx`DELETE FROM interview_sessions WHERE ${tx.owner()} AND id = ${id}`;
  if (audio.length) {
    // Only recordings no other interview still uses.
    await tx`
      DELETE FROM attachments WHERE ${tx.owner()} AND id IN ${tx.in(audio.map((a) => a.id))}
        AND id NOT IN (SELECT audio_attachment_id FROM interview_answers WHERE ${tx.owner()} AND audio_attachment_id IS NOT NULL)`;
  }
}
