import { createHash, randomUUID } from "node:crypto";
import type { Tx } from "@/lib/db/core";
import { lockAccount } from "@/lib/db/account-lock";
import { taskManifest } from "./catalog";
import { modelProfile } from "./generation";
import { CodingFailure, submissionInput, summarize, type CodingSubmission, type Snapshot, type ModelProfile } from "./schemas";

export async function getSubmission(tx: Tx, id: string) {
  const [row] = await tx<CodingSubmission[]>`SELECT * FROM ai_coding_submissions WHERE ${tx.owner()} AND id=${id}`;
  return row ?? null;
}
export async function listSubmissions(tx: Tx, questionId: string) {
  return tx<CodingSubmission[]>`SELECT * FROM ai_coding_submissions WHERE ${tx.owner()} AND question_id=${questionId} ORDER BY created_at DESC LIMIT 20`;
}
export function publicReport(row: CodingSubmission) {
  return { id: row.id, questionId: row.questionId, mode: row.mode, status: row.status, error: row.error, content: row.content,
    language: row.snapshot.language, model: row.snapshot.profile?.model ?? null, provider: row.snapshot.profile ? row.snapshot.profile.provider ?? "anthropic" : null, questionVersion: row.snapshot.questionVersion,
    taskHash: row.snapshot.taskHash, contextPolicy: "prompt_only", protocol: row.snapshot.profile?.protocol ?? "artifact-v1",
    createdAt: row.createdAt, trials: row.trials, ...summarize(row.trials, row.plannedTrials) };
}
export async function createSubmission(tx: Tx, input: unknown, selectedProfile?: ModelProfile | null) {
  const data = submissionInput.parse(input);
  const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  await lockAccount(tx);
  const [prior] = await tx<(CodingSubmission & { inputHash: string })[]>`SELECT * FROM ai_coding_submissions WHERE ${tx.owner()} AND request_id=${data.requestId}`;
  if (prior) {
    if (prior.inputHash !== hash) throw new CodingFailure(409, "请求标识已用于另一份提交，请新建评测");
    return prior;
  }
  const [q] = await tx<{ version: number; type: string; archivedAt: Date | null; answerKey: { language?: string; starter?: string } | null }[]>`
    SELECT version,type,archived_at,answer_key FROM questions WHERE ${tx.owner()} AND id=${data.questionId}`;
  if (!q || q.type !== "coding" || q.archivedAt) throw new CodingFailure(404, "可评测的编程题不存在或已归档");
  const language = q.answerKey?.language ?? "javascript";
  const manifest = await taskManifest(data.questionId, language, tx);
  if (data.mode === "prompt" && selectedProfile === null) throw new CodingFailure(403, "请先配置自己的模型，或申请共享模型并等待审批");
  const snapshot: Snapshot = { questionVersion: q.version, language, starter: q.answerKey?.starter ?? "", ...manifest,
    profile: data.mode === "prompt" ? selectedProfile ?? modelProfile() : null };
  const since = new Date(tx.now.getTime() - 3600_000);
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_coding_submissions WHERE ${tx.owner()} AND created_at>${since}`;
  if (n >= 30) throw new CodingFailure(429, "每小时最多提交 30 次编程评测");
  if (data.mode === "prompt") {
    const [{ n: used }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()} AND created_at>${since}`;
    if (used + data.trials > 30) throw new CodingFailure(429, "本小时 AI 剩余额度不足以完成这些生成次数");
    for (let i = 0; i < data.trials; i++) await tx`INSERT INTO ai_usage(id,owner_id,kind,created_at) VALUES(${randomUUID()},${tx.userId},'grade',${tx.now})`;
  }
  const id = randomUUID();
  await tx`INSERT INTO ai_coding_submissions(id,owner_id,question_id,request_id,input_hash,mode,content,planned_trials,snapshot,trials,status,created_at,updated_at)
    VALUES(${id},${tx.userId},${data.questionId},${data.requestId},${hash},${data.mode},${data.content},${data.trials},${tx.json(snapshot)},${tx.json([])},'queued',${tx.now},${tx.now})`;
  return (await getSubmission(tx, id))!;
}
export async function cancelSubmission(tx: Tx, id: string) {
  await tx`UPDATE ai_coding_submissions SET status='cancelled',lease_token=NULL,lease_until=NULL,updated_at=${tx.now}
    WHERE ${tx.owner()} AND id=${id} AND status IN ('queued','running')`;
  return getSubmission(tx, id);
}
