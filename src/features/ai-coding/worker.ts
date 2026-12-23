import { randomUUID } from "node:crypto";
import { withUser, type Tx } from "@/lib/db/core";
import { getJudge, type JudgeRequest, type JudgeResult } from "@/lib/judge";
import { taskManifest } from "./catalog";
import { generateCode, type Generation } from "./generation";
import { finishAiUsage } from "@/features/ai/usage";
import { getSubmission } from "./service";
import { CodingFailure, type CodingSubmission, type ModelProfile, type Trial } from "./schemas";
import { resolveModelConfig } from "@/features/ai/model-settings";
import { evaluationTask, judgeEvaluation, type EvaluationTask } from "@/features/questions/coding-judge";
import { ActionFailure } from "@/lib/action-failure";

type Dependencies = {
  generate?: (profile: ModelProfile, prompt: string, language: string, starter: string, signal: AbortSignal) => Promise<Generation>;
  judge?: (request: JudgeRequest, signal?: AbortSignal) => Promise<JudgeResult>;
  manifest?: typeof taskManifest;
  signal?: AbortSignal;
};
const RENEW_MS = 2 * 60_000;
const leaseUntil = (tx: Tx) => new Date(tx.now.getTime() + 10 * 60_000);
async function claim(tx: Tx) {
  // A crashed worker may have made a billable model request. Never silently regenerate it.
  await tx`UPDATE ai_coding_submissions SET status='infra_failed',error='后台评测中断，已有试验已保留；请新建评测',lease_token=NULL,lease_until=NULL,updated_at=${tx.now}
    WHERE ${tx.owner()} AND status='running' AND lease_until<${tx.now}`;
  const [job] = await tx<CodingSubmission[]>`SELECT * FROM ai_coding_submissions WHERE ${tx.owner()} AND status='queued' ORDER BY created_at,id LIMIT 1${tx.forUpdate()}`;
  if (!job) return null;
  const token = randomUUID();
  await tx`UPDATE ai_coding_submissions SET status='running',lease_token=${token},lease_until=${leaseUntil(tx)},updated_at=${tx.now}
    WHERE ${tx.owner()} AND id=${job.id} AND status='queued'`;
  return { ...job, status: "running" as const, leaseToken: token };
}

type Grade = Pick<Trial, "passed" | "total" | "verdict" | "source" | "message">;

/** A program's result on the question's own cases, or on the judge host's catalog (which proves its version by the hash). */
async function grade(job: CodingSubmission, own: EvaluationTask | null, code: string, signal: AbortSignal, judge?: Dependencies["judge"]): Promise<Grade> {
  if (own && !judge) {
    const run = await judgeEvaluation(job.questionId, own, code, signal).catch((e: unknown) => {
      signal.throwIfAborted();
      throw e instanceof ActionFailure ? new CodingFailure(503, `${e.message.replace(/。$/, "")}；未将服务故障计成答错`) : e;
    });
    const why = run.verdict !== "AC" && run.verdict !== "WA" ? run.message?.trim().slice(0, 1500) : undefined;
    return { passed: run.passed, total: run.total, verdict: run.verdict, ...(run.source ? { source: run.source } : {}), ...(why ? { message: why } : {}) };
  }
  const result = await (judge ?? ((r, s) => getJudge().run(r, s)))({ questionId: job.questionId, language: job.snapshot.language, code, taskHash: job.snapshot.taskHash }, signal);
  signal.throwIfAborted();
  if (result.status !== "judged") throw new CodingFailure(503, "判题服务无法完成评测，未将服务故障计成答错；请检查后台配置");
  if (result.taskHash !== job.snapshot.taskHash || result.total !== job.snapshot.cases) throw new CodingFailure(409, "判题服务的测试版本与本次评测不一致");
  return { passed: result.passed, total: result.total, ...(result.source ? { source: result.source } : {}), ...(result.verdict ? { verdict: result.verdict } : {}) };
}

/** All expensive work runs outside database transactions. Checkpoints are fenced by a lease token. */
export async function runNextSubmission(userId: string, deps: Dependencies = {}): Promise<boolean> {
  const job = await withUser(userId, claim);
  if (!job) return false;
  const controller = new AbortController();
  const signal = deps.signal ? AbortSignal.any([controller.signal, deps.signal]) : controller.signal;
  let polling = false;
  let renewed = Date.now();
  const poll = setInterval(() => {
    if (polling) return;
    polling = true;
    // One trial may run a thousand cases: the lease goes on while this worker does.
    const renew = Date.now() - renewed > RENEW_MS;
    void withUser(userId, async (tx) => {
      if (renew) await tx`UPDATE ai_coding_submissions SET lease_until=${leaseUntil(tx)}
        WHERE ${tx.owner()} AND id=${job.id} AND status='running' AND lease_token=${job.leaseToken} AND lease_until>${tx.now}`;
      return getSubmission(tx, job.id);
    }).then((row) => {
      if (renew) renewed = Date.now();
      if (!row || row.status !== "running" || row.leaseToken !== job.leaseToken) controller.abort();
    }).catch(() => controller.abort()).finally(() => { polling = false; });
  }, 1000);
  const save = async (trials: Trial[], status: "running" | "completed") => withUser(userId, async (tx) => {
    const rows = await tx<{ id: string }[]>`UPDATE ai_coding_submissions SET trials=${tx.json(trials)},status=${status},updated_at=${tx.now},lease_until=${leaseUntil(tx)}
      WHERE ${tx.owner()} AND id=${job.id} AND status='running' AND lease_token=${job.leaseToken} AND lease_until>${tx.now} RETURNING id`;
    return rows.length > 0;
  });
  try {
    const manifest = await withUser(userId, (tx) => (deps.manifest ?? taskManifest)(job.questionId, job.snapshot.language, tx));
    const own = await withUser(userId, (tx) => evaluationTask(tx, job.questionId));
    if (manifest.taskHash !== job.snapshot.taskHash || manifest.cases !== job.snapshot.cases) throw new CodingFailure(409, "测试用例版本已变更，请重新提交评测");
    // Known before any model call is paid for.
    if (!deps.judge && !getJudge().available) throw new CodingFailure(503, "评测 worker 没有配置判题服务（JUDGE_URL 或 JUDGE_LOCAL_URL），没有调用模型");
    const trials: Trial[] = [...job.trials];
    for (let index = trials.length; index < job.plannedTrials; index++) {
      signal.throwIfAborted();
      const note = (ok: boolean, g?: Generation) => job.mode === "prompt" ? finishAiUsage(userId, { refId: job.id }, { ok, model: job.snapshot.profile!.model, inputTokens: g?.inputTokens, outputTokens: g?.outputTokens }) : undefined;
      let produced: Generation;
      if (job.mode === "artifact") produced = { code: job.content, inputTokens: 0, outputTokens: 0 };
      else if (deps.generate) produced = await deps.generate(job.snapshot.profile!, job.content, job.snapshot.language, job.snapshot.starter, signal);
      else {
        const config = await resolveModelConfig(userId);
        if (!config) throw new CodingFailure(403, "模型未配置或共享模型权限已被撤销，请检查 AI 助手设置");
        try {
          produced = await generateCode(job.snapshot.profile!, job.content, job.snapshot.language, job.snapshot.starter, signal, config, job.snapshot.style);
        } catch (error) {
          await note(false);
          throw error;
        }
      }
      await note(!!produced.code, produced);
      signal.throwIfAborted();
      let trial: Trial;
      if (!produced.code) trial = { index: index + 1, passed: 0, total: job.snapshot.cases, code: "", outcome: "invalid_artifact", ...(produced.problem ? { message: produced.problem } : {}), inputTokens: produced.inputTokens, outputTokens: produced.outputTokens };
      else {
        trial = { index: index + 1, ...await grade(job, own, produced.code, signal, deps.judge), code: produced.code, outcome: "judged",
          inputTokens: produced.inputTokens, outputTokens: produced.outputTokens };
      }
      trials.push(trial);
      if (!await save(trials, trials.length === job.plannedTrials ? "completed" : "running")) return true;
    }
  } catch (error) {
    await withUser(userId, (tx) => tx`UPDATE ai_coding_submissions SET status='infra_failed',error=${error instanceof CodingFailure ? error.message : "后台评测中断，请新建评测；已完成试验会保留"},lease_token=NULL,lease_until=NULL,updated_at=${tx.now}
      WHERE ${tx.owner()} AND id=${job.id} AND status='running' AND lease_token=${job.leaseToken} AND lease_until>${tx.now}`);
  } finally { clearInterval(poll); }
  return true;
}
