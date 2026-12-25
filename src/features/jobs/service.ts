import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { localDateKey, localTime } from "@/lib/time";
import { saveAsked } from "@/features/plans/retro";
import { isAhead, MODES, roundEnd, ROUND_OUTCOMES, STAGES, type Job, type Round, type Stage } from "./stages";

/**
 * 求职进度: applications with their stage, and the rounds of each with time and result. What
 * happens moves the application on: a first round makes it 面试中, a failed one 未通过. A job may
 * use a study plan; the plan's target date then follows the next round, so 面试冲刺 counts down to
 * it. After a round its 复盘 is asked for, and the questions go into the library.
 */
export const MAX_JOBS = 500;
export const MAX_ROUNDS = 30;
/** A round's 复盘 is asked for this many days. */
export const REVIEW_DAYS = 14;

const text = (max: number, label: string) => z.string().trim().max(max, `${label}最多 ${max} 字`).default("");
export const jobInput = z.object({
  company: z.string().trim().min(1, "请填写公司名称").max(80, "公司名称最多 80 字"),
  role: text(80, "岗位"),
  stage: z.enum(STAGES).default("applied"),
  appliedOn: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式无效")
    .transform((v) => v || null)
    .prefault(""),
  link: z
    .string()
    .trim()
    .max(1000, "链接太长")
    .transform((v) => (v && !/^[a-z][a-z\d+.-]*:/i.test(v) ? `https://${v}` : v))
    .refine((v) => !v || /^https?:\/\/[^\s]+$/i.test(v), "请填写 http 或 https 开头的链接")
    .default(""),
  place: text(60, "地点"),
  salary: text(60, "薪资"),
  jd: text(8000, "岗位描述"),
  notes: text(2000, "备注"),
});
export type JobInput = z.output<typeof jobInput>;

export const roundInput = z.object({
  name: z.string().trim().min(1, "请填写这一轮的名称").max(40, "名称最多 40 字"),
  /** The clock time in the user's time zone, or "" while it is not settled. */
  at: z.string().regex(/^(\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d)?$/, "时间格式无效").default(""),
  minutes: z.coerce.number().int().min(5, "至少 5 分钟").max(600, "最多 10 小时").default(60),
  mode: z.enum(MODES).default("online"),
  place: text(500, "地点或链接"),
  note: text(2000, "备注"),
  outcome: z.enum(ROUND_OUTCOMES).default("pending"),
});
export type RoundInput = z.output<typeof roundInput>;

export const roundReviewInput = z.object({
  outcome: z.enum(["passed", "waiting", "failed", "skipped"]),
  questions: z.string().max(20_000).default(""),
  note: z.string().trim().max(1000, "感受最多 1000 字").default(""),
});

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const roundColumns = (tx: Tx) => tx`id, job_id, name, starts_at, minutes, mode, place, note, outcome, reviewed_at, review_note, question_ids`;
const toRound = (r: Round): Round => ({ ...r, startsAt: r.startsAt ? new Date(r.startsAt) : null, reviewedAt: r.reviewedAt ? new Date(r.reviewedAt) : null, questionIds: r.questionIds ?? [] });

async function withRounds(tx: Tx, jobs: Omit<Job, "rounds">[]): Promise<Job[]> {
  if (!jobs.length) return [];
  const one = jobs.length === 1 ? tx`AND job_id = ${jobs[0].id}` : tx``;
  const rounds = (await tx<Round[]>`SELECT ${roundColumns(tx)} FROM job_rounds WHERE ${tx.owner()} ${one} ORDER BY created_at, id`).map(toRound);
  // By time; those without one stay where they were added, at the end.
  rounds.sort((a, b) => (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity) || 0);
  const by = new Map<string, Round[]>();
  for (const r of rounds) by.set(r.jobId, [...(by.get(r.jobId) ?? []), r]);
  return jobs.map((j) => ({ ...j, rounds: by.get(j.id) ?? [] }));
}

const jobColumns = (tx: Tx) => tx`id, company, role, stage, CAST(applied_on AS TEXT) AS applied_on, link, place, salary, jd, notes, plan_id, created_at, updated_at, version`;

export async function listJobs(tx: Tx): Promise<Job[]> {
  return withRounds(tx, await tx<Omit<Job, "rounds">[]>`SELECT ${jobColumns(tx)} FROM job_applications WHERE ${tx.owner()} ORDER BY updated_at DESC, id`);
}

export async function getJob(tx: Tx, id: string): Promise<Job | null> {
  const rows = await tx<Omit<Job, "rounds">[]>`SELECT ${jobColumns(tx)} FROM job_applications WHERE ${tx.owner()} AND id = ${id}`;
  return (await withRounds(tx, rows))[0] ?? null;
}

const need = async (tx: Tx, id: string) => {
  const job = await getJob(tx, id);
  if (!job) throw new ActionFailure("NOT_FOUND", "这条投递记录不存在。");
  return job;
};

export type RoundWithJob = Round & { company: string; role: string; topic: string | null };

/** Rounds from `from` until `to` that are still open, soonest first, with their company. */
export async function roundsBetween(tx: Tx, from: Date, to: Date): Promise<RoundWithJob[]> {
  const rows = await tx<RoundWithJob[]>`
    SELECT r.id, r.job_id, r.name, r.starts_at, r.minutes, r.mode, r.place, r.note, r.outcome, r.reviewed_at, r.review_note, r.question_ids,
      j.company, j.role
    FROM job_rounds r JOIN job_applications j ON j.id = r.job_id
    WHERE ${tx.owner("r")} AND r.outcome = 'pending' AND r.starts_at IS NOT NULL AND r.starts_at >= ${from} AND r.starts_at < ${to}
      AND j.stage NOT IN ('rejected', 'withdrawn')
    ORDER BY r.starts_at, r.id`;
  return rows.map((r) => ({ ...r, ...toRound(r) }));
}

const DAY = 86400_000;
/** The rounds coming up in the next `days` days (one going on now counts). */
export async function upcomingRounds(tx: Tx, days: number): Promise<RoundWithJob[]> {
  const rows = await roundsBetween(tx, new Date(tx.now.getTime() - DAY / 2), new Date(tx.now.getTime() + days * DAY));
  return rows.filter((r) => isAhead(r, tx.now));
}

export type RoundReview = { roundId: string; jobId: string; company: string; name: string; daysAgo: number };
/** Rounds that are over and have no 复盘 yet, for REVIEW_DAYS. */
export async function roundsToReview(tx: Tx, timezone: string): Promise<RoundReview[]> {
  const today = Date.parse(localDateKey(tx.now, timezone));
  return (await roundsBetween(tx, new Date(tx.now.getTime() - REVIEW_DAYS * DAY), tx.now))
    .filter((r) => !r.reviewedAt && roundEnd(r)! <= tx.now.getTime())
    .map((r) => ({ roundId: r.id, jobId: r.jobId, company: r.company, name: r.name, daysAgo: Math.round((today - Date.parse(localDateKey(r.startsAt!, timezone))) / DAY) }));
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** 投递日期 for a stage: filled in with today once an application is sent. */
const appliedOn = (tx: Tx, stage: Stage, given: string | null, tz: string) => given ?? (stage === "wish" || stage === "withdrawn" ? null : localDateKey(tx.now, tz));

export async function createJob(tx: Tx, ownerId: string, input: JobInput, tz: string): Promise<{ id: string }> {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM job_applications WHERE ${tx.owner()}`;
  if (Number(n) >= MAX_JOBS) throw new ActionFailure("LIMIT", `最多记录 ${MAX_JOBS} 条投递，请先删除一些不再需要的。`);
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO job_applications ${tx.values([{ ownerId, ...input, appliedOn: appliedOn(tx, input.stage, input.appliedOn, tz), createdAt: tx.now, updatedAt: tx.now }])} RETURNING id`;
  return row;
}

export async function updateJob(tx: Tx, id: string, version: number, input: JobInput, tz: string) {
  const res = await tx`
    UPDATE job_applications SET company = ${input.company}, role = ${input.role}, stage = ${input.stage}, applied_on = ${appliedOn(tx, input.stage, input.appliedOn, tz)},
      link = ${input.link}, place = ${input.place}, salary = ${input.salary}, jd = ${input.jd}, notes = ${input.notes}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${id} AND version = ${version}`;
  if (res.count) return;
  await need(tx, id);
  throw new ActionFailure("CONFLICT", "这条记录已在其他地方修改，请刷新后再编辑。");
}

export async function moveJob(tx: Tx, id: string, stage: Stage, tz: string) {
  const job = await need(tx, id);
  if (job.stage === stage) return;
  await tx`UPDATE job_applications SET stage = ${stage}, applied_on = ${appliedOn(tx, stage, job.appliedOn, tz)}, updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
}

export async function deleteJob(tx: Tx, id: string) {
  await tx`DELETE FROM job_applications WHERE ${tx.owner()} AND id = ${id}`;
}

/** The plan's target date follows the soonest round of the jobs that use it. */
async function followRounds(tx: Tx, planId: string | null, tz: string) {
  if (!planId) return;
  const rounds = (await tx<Round[]>`
    SELECT r.id, r.job_id, r.name, r.starts_at, r.minutes, r.mode, r.place, r.note, r.outcome, r.reviewed_at, r.review_note, r.question_ids
    FROM job_rounds r JOIN job_applications j ON j.id = r.job_id
    WHERE ${tx.owner("r")} AND j.plan_id = ${planId} AND r.outcome = 'pending' AND r.starts_at IS NOT NULL ORDER BY r.starts_at`).map(toRound);
  const next = rounds.find((r) => isAhead(r, tx.now));
  if (!next) return;
  const date = localDateKey(next.startsAt!, tz);
  await tx`UPDATE study_plans SET target_date = ${date}, updated_at = ${tx.now}, version = version + 1
    WHERE ${tx.owner()} AND id = ${planId} AND status = 'active' AND (target_date IS NULL OR target_date <> ${date})`;
}

export async function linkPlan(tx: Tx, id: string, planId: string | null, tz: string) {
  await need(tx, id);
  if (planId) {
    const [plan] = await tx`SELECT 1 FROM study_plans WHERE ${tx.owner()} AND id = ${planId}`;
    if (!plan) throw new ActionFailure("NOT_FOUND", "学习计划不存在。");
  }
  await tx`UPDATE job_applications SET plan_id = ${planId}, updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${id}`;
  await followRounds(tx, planId, tz);
}

/** Moves the application along with what a round says; returns the new stage when it changed. */
async function advance(tx: Tx, job: Job, outcome: Round["outcome"], tz: string): Promise<Stage | null> {
  const stage: Stage = outcome === "failed" ? "rejected" : job.stage === "wish" || job.stage === "applied" ? "interviewing" : job.stage;
  const open = job.stage !== "offer" && job.stage !== "rejected" && job.stage !== "withdrawn";
  const to = open && outcome !== "cancelled" ? stage : job.stage;
  await tx`UPDATE job_applications SET stage = ${to}, applied_on = COALESCE(applied_on, ${localDateKey(tx.now, tz)}), updated_at = ${tx.now}, version = version + 1 WHERE ${tx.owner()} AND id = ${job.id}`;
  return to === job.stage ? null : to;
}

/** Reminders already past when a round is written down are not sent afterwards. */
const remindedFor = (at: Date | null, now: Date) => (!at ? 0 : at.getTime() - now.getTime() <= 3600_000 ? 2 : at.getTime() - now.getTime() <= DAY ? 1 : 0);

export async function saveRound(tx: Tx, ownerId: string, jobId: string, roundId: string | null, input: RoundInput, tz: string): Promise<{ id: string; stage: Stage | null }> {
  const job = await need(tx, jobId);
  const at = input.at ? localTime(input.at.slice(0, 10), input.at.slice(11), tz) : null;
  let id = roundId;
  if (id) {
    const before = job.rounds.find((r) => r.id === id);
    if (!before) throw new ActionFailure("NOT_FOUND", "这一轮面试不存在。");
    const moved = (before.startsAt?.getTime() ?? null) !== (at?.getTime() ?? null);
    await tx`
      UPDATE job_rounds SET name = ${input.name}, starts_at = ${at}, minutes = ${input.minutes}, mode = ${input.mode}, place = ${input.place}, note = ${input.note},
        outcome = ${input.outcome}, updated_at = ${tx.now} ${moved ? tx`, reminded = ${remindedFor(at, tx.now)}` : tx``}
      WHERE ${tx.owner()} AND id = ${id}`;
  } else {
    if (job.rounds.length >= MAX_ROUNDS) throw new ActionFailure("LIMIT", `一条投递最多 ${MAX_ROUNDS} 轮。`);
    const { at: _at, ...rest } = input;
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO job_rounds ${tx.values([{ ownerId, jobId, ...rest, startsAt: at, reminded: remindedFor(at, tx.now), questionIds: tx.json([]), createdAt: tx.now, updatedAt: tx.now }])} RETURNING id`;
    id = row.id;
  }
  const stage = await advance(tx, job, input.outcome, tz);
  await followRounds(tx, job.planId, tz);
  return { id: id!, stage };
}

export async function deleteRound(tx: Tx, id: string, tz: string) {
  const [r] = await tx<{ planId: string | null }[]>`
    SELECT j.plan_id FROM job_rounds r JOIN job_applications j ON j.id = r.job_id WHERE ${tx.owner("r")} AND r.id = ${id}`;
  if (!r) return;
  await tx`DELETE FROM job_rounds WHERE ${tx.owner()} AND id = ${id}`;
  await followRounds(tx, r.planId, tz);
}

/** 复盘 of a round: the questions into the library, the result on the round (and the application). */
export async function reviewRound(tx: Tx, ownerId: string, id: string, input: z.output<typeof roundReviewInput>, tz: string) {
  const [found] = await tx<{ jobId: string }[]>`SELECT job_id FROM job_rounds WHERE ${tx.owner()} AND id = ${id}`;
  if (!found) throw new ActionFailure("NOT_FOUND", "这一轮面试不存在。");
  const job = await need(tx, found.jobId);
  const round = job.rounds.find((r) => r.id === id)!;
  if (round.reviewedAt) throw new ActionFailure("CONFLICT", "这一轮已经复盘过了。");
  if (input.outcome === "skipped" && input.questions.trim()) throw new ActionFailure("VALIDATION", "跳过复盘时不保存题目。");
  const [topic] = job.planId
    ? await tx<{ name: string }[]>`
        SELECT t.name FROM study_plan_topics pt JOIN topics t ON t.id = pt.topic_id WHERE ${tx.owner("pt")} AND pt.plan_id = ${job.planId} ORDER BY t.sort_order, lower(t.name) LIMIT 1`
    : [];
  const day = round.startsAt ? localDateKey(round.startsAt, tz) : localDateKey(tx.now, tz);
  const asked = await saveAsked(tx, ownerId, input.questions, { topic: topic?.name ?? "", sourceNote: `「${job.company} · ${round.name}」面试真题 · ${day}`.slice(0, 500) });
  const outcome = input.outcome === "passed" || input.outcome === "failed" ? input.outcome : round.outcome;
  await tx`
    UPDATE job_rounds SET outcome = ${outcome}, reviewed_at = ${tx.now}, review_note = ${input.note}, question_ids = ${tx.json(asked.ids)}, updated_at = ${tx.now}
    WHERE ${tx.owner()} AND id = ${id}`;
  const stage = outcome === "pending" ? null : await advance(tx, job, outcome, tz);
  await followRounds(tx, job.planId, tz);
  return { ...asked, stage, jobId: job.id };
}

/** Which of the rounds' questions are still in the library. */
export async function liveQuestions(tx: Tx, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND archived_at IS NULL AND id IN ${tx.in(ids)}`).map((r) => r.id));
}
