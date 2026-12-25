import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { createDraft } from "@/features/ai/service";
import type { SplitPayload } from "@/features/ai/schemas";
import { LIMITS } from "@/lib/validation/limits";
import { answered, DEPTHS, hideContacts, MATERIAL_MAX, MAX_RESUMES, MAX_TALKS, PROJECT_TOPIC, RESUME_MAX, type Resume, type ResumeProject, type Talk, type TalkReport, type Turn } from "./shared";

/**
 * 简历深挖: a résumé is kept as text with the projects the AI found in it. A conversation is about
 * one project (or the whole résumé), question after question, each digging into the last answer or
 * turning to something new; it ends in a report, and its questions can be kept in the library.
 */
export const resumeInput = z.object({
  name: z.string().trim().min(1, "请填写名称").max(80, "名称最多 80 字"),
  content: z.string().trim().min(50, "简历内容太短，至少 50 字").max(RESUME_MAX, `简历最多 ${RESUME_MAX.toLocaleString()} 字，请删去无关的部分`),
});
export const talkInput = z.object({
  resumeId: z.uuid(),
  /** Which of the résumé's projects; null: the whole of it. */
  project: z.number().int().min(0).nullable().default(null),
  jobId: z.uuid().nullable().default(null),
  depth: z.union(DEPTHS.map((d) => z.literal(d))).default(8),
});

export const listResumes = (tx: Tx) => tx<Resume[]>`SELECT id, name, content, projects, created_at, updated_at FROM resumes WHERE ${tx.owner()} ORDER BY updated_at DESC, id`;

export async function getResume(tx: Tx, id: string): Promise<Resume> {
  const [r] = await tx<Resume[]>`SELECT id, name, content, projects, created_at, updated_at FROM resumes WHERE ${tx.owner()} AND id = ${id}`;
  if (!r) throw new ActionFailure("NOT_FOUND", "这份简历不存在。");
  return r;
}

/** Saves a résumé; `read` says that its projects have to be found (again). */
export async function saveResume(tx: Tx, ownerId: string, id: string | null, input: z.output<typeof resumeInput>): Promise<{ id: string; read: boolean }> {
  if (id) {
    const before = await getResume(tx, id);
    const read = before.content !== input.content || !before.projects.length;
    await tx`UPDATE resumes SET name = ${input.name}, content = ${input.content}, updated_at = ${tx.now} WHERE ${tx.owner()} AND id = ${id}`;
    return { id, read };
  }
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM resumes WHERE ${tx.owner()}`;
  if (Number(n) >= MAX_RESUMES) throw new ActionFailure("LIMIT", `最多保存 ${MAX_RESUMES} 份简历，请先删除不再需要的。`);
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO resumes (owner_id, name, content, projects, created_at, updated_at) VALUES (${ownerId}, ${input.name}, ${input.content}, ${tx.json([])}, ${tx.now}, ${tx.now}) RETURNING id`;
  return { id: row.id, read: true };
}

/** The projects found in `content` (none when the text was changed meanwhile). */
export async function setProjects(tx: Tx, id: string, content: string, projects: ResumeProject[]) {
  if ((await getResume(tx, id)).content !== content) return;
  await tx`UPDATE resumes SET projects = ${tx.json(projects)} WHERE ${tx.owner()} AND id = ${id}`;
}

export async function deleteResume(tx: Tx, id: string) {
  await tx`DELETE FROM resumes WHERE ${tx.owner()} AND id = ${id}`;
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

const columns = (tx: Tx) => tx`id, resume_id, job_id, title, depth, turns, report, status, created_at, ended_at`;
export const listTalks = (tx: Tx) => tx<Talk[]>`SELECT ${columns(tx)} FROM resume_talks WHERE ${tx.owner()} ORDER BY created_at DESC, id LIMIT 50`;

export async function getTalk(tx: Tx, id: string): Promise<Talk | null> {
  return (await tx<Talk[]>`SELECT ${columns(tx)} FROM resume_talks WHERE ${tx.owner()} AND id = ${id}`)[0] ?? null;
}

export async function startTalk(tx: Tx, ownerId: string, input: z.output<typeof talkInput>): Promise<{ id: string }> {
  const resume = await getResume(tx, input.resumeId);
  const project = input.project === null ? null : resume.projects[input.project];
  if (project === undefined) throw new ActionFailure("CONFLICT", "简历刚刚更新过，请重新选择项目。");
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM resume_talks WHERE ${tx.owner()}`;
  if (Number(n) >= MAX_TALKS) throw new ActionFailure("LIMIT", `最多保留 ${MAX_TALKS} 场记录，请先删除一些。`);
  if (input.jobId && !(await tx`SELECT 1 FROM job_applications WHERE ${tx.owner()} AND id = ${input.jobId}`).length) throw new ActionFailure("NOT_FOUND", "这条投递记录不存在。");
  const material = hideContacts(project ? `${project.name}\n${project.summary}\n\n${project.detail}` : resume.content).slice(0, MATERIAL_MAX);
  const title = project?.name ?? `${resume.name}（整份简历）`;
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO resume_talks (owner_id, resume_id, job_id, title, material, depth, turns, created_at)
    VALUES (${ownerId}, ${resume.id}, ${input.jobId}, ${title.slice(0, 120)}, ${material}, ${input.depth}, ${tx.json([])}, ${tx.now}) RETURNING id`;
  return row;
}

export type TalkContext = Talk & { material: string; jobRole: string; jd: string };

/** An active conversation with what the interviewer knows. */
export async function talkContext(tx: Tx, id: string): Promise<TalkContext> {
  const [t] = await tx<TalkContext[]>`
    SELECT t.id, t.resume_id, t.job_id, t.title, t.depth, t.turns, t.report, t.status, t.created_at, t.ended_at, t.material,
      coalesce(j.role, '') AS job_role, coalesce(j.jd, '') AS jd
    FROM resume_talks t LEFT JOIN job_applications j ON j.id = t.job_id WHERE ${tx.owner("t")} AND t.id = ${id}${tx.forUpdate("t")}`;
  if (!t) throw new ActionFailure("NOT_FOUND", "这场面试不存在。");
  if (t.status !== "active") throw new ActionFailure("CONFLICT", "这场面试已经结束。");
  return t;
}

const setTurns = (tx: Tx, id: string, turns: Turn[]) => tx`UPDATE resume_talks SET turns = ${tx.json(turns)} WHERE ${tx.owner()} AND id = ${id}`;

/** Records the answer to question `n` (from 0; null: skipped). Sent twice, the first one counts. */
export async function answerTurn(tx: Tx, id: string, n: number, text: string | null): Promise<Turn[]> {
  const { turns } = await talkContext(tx, id);
  if (turns[n]?.status !== "pending") return turns;
  const answer = (text ?? "").trim().slice(0, LIMITS.interviewAnswerMax);
  const next = turns.map((t, i): Turn => (i === n ? { ...t, answer, status: answer ? "answered" : "skipped" } : t));
  await setTurns(tx, id, next);
  return next;
}

/** Adds the next question, unless one is open already or the conversation has run its length. */
export async function askTurn(tx: Tx, id: string, q: { question: string; dig: boolean; remark: string }): Promise<Turn[]> {
  const { turns, depth } = await talkContext(tx, id);
  if (turns.length >= depth || turns.some((t) => t.status === "pending")) return turns;
  const next: Turn[] = [...turns, { prompt: q.question.slice(0, 500), dig: q.dig && turns.length > 0, remark: turns.length ? q.remark.slice(0, 300) : "", answer: "", status: "pending" }];
  await setTurns(tx, id, next);
  return next;
}

/** Ends a conversation with its report; an open question is dropped. */
export async function finishTalk(tx: Tx, id: string, report: TalkReport | null) {
  const { turns } = await talkContext(tx, id);
  const asked = turns.filter((t) => t.status !== "pending");
  await tx`UPDATE resume_talks SET turns = ${tx.json(asked)}, report = ${report ? tx.json(report) : null}, status = 'completed', ended_at = ${tx.now} WHERE ${tx.owner()} AND id = ${id}`;
}

export async function deleteTalk(tx: Tx, id: string) {
  await tx`DELETE FROM resume_talks WHERE ${tx.owner()} AND id = ${id}`;
}

export type TalkDraft = { id: string; kind: "split"; title: string; payload: SplitPayload; model: string; createdAt: string; version: number };

/** The draft made from a report: waiting for a look, dealt with, or (still) none. */
export async function talkDraft(tx: Tx, talk: Talk): Promise<{ state: "none" | "done" } | { state: "pending"; draft: TalkDraft }> {
  if (!talk.report?.draft) return { state: "none" };
  const [d] = await tx<(TalkDraft & { status: string })[]>`SELECT id, kind, status, title, payload, model, created_at, version FROM ai_drafts WHERE ${tx.owner()} AND id = ${talk.report.draft}`;
  if (!d) return { state: "none" };
  if (d.status !== "pending") return { state: "done" };
  return { state: "pending", draft: { id: d.id, kind: d.kind, title: d.title, payload: d.payload, model: d.model, version: d.version, createdAt: new Date(d.createdAt).toISOString() } };
}

/** The questions that were answered, with the report's better answers, as a question draft. */
export async function draftTalk(tx: Tx, ownerId: string, id: string): Promise<void> {
  const talk = await getTalk(tx, id);
  if (!talk?.report || !answered(talk.turns)) throw new ActionFailure("NOT_FOUND", "没有可以保存的问题。");
  if ((await talkDraft(tx, talk)).state === "pending") return;
  const better = new Map(talk.report.answers.map((a) => [a.n, a]));
  const questions = talk.turns.flatMap((t, i): SplitPayload["questions"] =>
    t.status !== "answered"
      ? []
      : [{ type: "essay", prompt: `【${talk.title}】${t.prompt}`.slice(0, 2000), key_points_md: better.get(i + 1)?.points ?? "", answer_md: better.get(i + 1)?.answer || t.answer, topic: PROJECT_TOPIC, tags: ["简历"], difficulty: "medium" }],
  );
  const draft = await createDraft(tx, ownerId, { kind: "split", title: `简历深挖：${talk.title}`, payload: { questions } satisfies SplitPayload, model: "AI" });
  await tx`UPDATE resume_talks SET report = ${tx.json({ ...talk.report, draft: draft.id })} WHERE ${tx.owner()} AND id = ${id}`;
}
