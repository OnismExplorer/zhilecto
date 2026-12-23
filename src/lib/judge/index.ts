import "server-only";
import { z } from "zod";
import { readBodyLimited } from "@/lib/request-body";
import { codingScore } from "@/lib/coding-task";
import type { Catalog } from "../../../services/judge/contracts";

/**
 * Coding-question judge: remote HTTP with optional independent local Docker-service failover.
 * By default no judge is configured and coding answers
 * are self-assessed (with the optional AI score). A real judge runs submitted code in a sandbox
 * against test cases; it plugs in here without touching practice or exams:
 *
 *   JUDGE_PROVIDER=http  JUDGE_URL=https://judge.internal/run  [JUDGE_TOKEN=…]
 *   JUDGE_LOCAL_URL=http://127.0.0.1:4011/run  JUDGE_LOCAL_TOKEN=…
 *
 * The HTTP contract: POST JSON { language, code, questionId } → { passed: number, total: number,
 * message?: string }. The judge owns the test cases (keyed by questionId). Never run user code
 * inside the web server process. The included implementation and deployment guide live in
 * services/judge/ and docs/JUDGE.md.
 */
export type JudgeRequest = { questionId: string; language: string; code: string; taskHash?: string; task?: Catalog[string] };
export type JudgeResult =
  | { status: "unavailable" }
  | { status: "judged"; passed: number; total: number; message?: string; source?: "remote" | "local"; taskHash?: string; verdict?: "AC" | "WA" | "CE" | "RE" | "TLE" | "OLE" }
  | { status: "error"; message: string; retryable?: boolean };

/** What a program printed for each input of `task` (no comparison), for generating expected outputs. */
export type ExecuteRequest = JudgeRequest & { task: Catalog[string] };
export type ExecVerdict = "OK" | "CE" | "RE" | "TLE" | "OLE" | "NOT_UTF8";
export type ExecuteResult =
  | { status: "unavailable" }
  | { status: "executed"; results: { verdict: ExecVerdict; stdout?: string; message?: string; timeMs?: number }[]; source?: "remote" | "local" }
  | { status: "error"; message: string; retryable?: boolean };

export interface Judge {
  readonly name: string;
  readonly available: boolean;
  run(req: JudgeRequest, signal?: AbortSignal): Promise<JudgeResult>;
  execute?(req: ExecuteRequest, signal?: AbortSignal): Promise<ExecuteResult>;
}

class NullJudge implements Judge {
  readonly name = "none";
  readonly available = false;
  async run(): Promise<JudgeResult> {
    return { status: "unavailable" };
  }
  async execute(): Promise<ExecuteResult> {
    return { status: "unavailable" };
  }
}

const executeResponse = z.object({ results: z.array(z.object({ verdict: z.enum(["OK", "CE", "RE", "TLE", "OLE", "NOT_UTF8"]), stdout: z.string().max(65536).optional(), message: z.string().max(5000).optional(), timeMs: z.number().nonnegative().optional() })) });

class HttpJudge implements Judge {
  readonly name = "http";
  readonly available = true;
  constructor(
    private url: string,
    private token: string | undefined,
    private timeoutMs = 70_000,
  ) {}
  private async post(url: string, req: JudgeRequest, limit: number, signal?: AbortSignal): Promise<{ ok: true; body: unknown } | { ok: false; httpStatus?: number; error: Extract<JudgeResult, { status: "error" }> }> {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
        body: JSON.stringify(req),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs),
        redirect: "error",
      });
      if (!res.ok) {
        await res.body?.cancel();
        return { ok: false, httpStatus: res.status, error: { status: "error", message: `判题服务返回 ${res.status}`, retryable: res.status === 429 || res.status >= 500 } };
      }
      return { ok: true, body: JSON.parse(Buffer.from(await readBodyLimited(res, limit)).toString("utf8")) };
    } catch {
      return { ok: false, error: { status: "error", message: "无法连接判题服务", retryable: !signal?.aborted } };
    }
  }
  async run(req: JudgeRequest, signal?: AbortSignal): Promise<JudgeResult> {
    const res = await this.post(this.url, req, 16000, signal);
    if (!res.ok) return res.error;
    const parsed = z.object({
      passed: z.number().int().nonnegative(), total: z.number().int().positive(), message: z.string().optional(), taskHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      verdict: z.enum(["AC", "WA", "CE", "RE", "TLE", "OLE"]).optional(),
    }).refine((v) => v.passed <= v.total).safeParse(res.body);
    if (!parsed.success) {
      return { status: "error", message: "判题服务的响应格式无效", retryable: true };
    }
    const { passed, total, message, taskHash, verdict } = parsed.data;
    return { status: "judged", passed, total, message: message?.slice(0, 500), ...(taskHash ? { taskHash } : {}), ...(verdict ? { verdict } : {}) };
  }
  /** POST /execute next to /run on the same service. */
  async execute(req: ExecuteRequest, signal?: AbortSignal): Promise<ExecuteResult> {
    const res = await this.post(new URL("execute", this.url).toString(), req, 8_000_000, signal);
    // An older service (no /execute) or one that only judges its own catalog.
    if (!res.ok) return res.httpStatus === 404 || res.httpStatus === 403
      ? { ...res.error, message: "判题服务不支持运行网站题目的代码：请升级判题服务并设置 JUDGE_ALLOW_INLINE_TASKS=true" }
      : res.error;
    const parsed = executeResponse.safeParse(res.body);
    if (!parsed.success || parsed.data.results.length !== req.task.cases.length) return { status: "error", message: "判题服务的响应格式无效", retryable: true };
    return { status: "executed", results: parsed.data.results };
  }
}

/** A local executor is independent of the remote executor, not another URL for the same backend. */
class FailoverJudge implements Judge {
  readonly name = "http+local";
  readonly available = true;
  private retryRemoteAt = 0;
  constructor(private remote: Judge, private local: Judge) {}
  async run(req: JudgeRequest, signal?: AbortSignal): Promise<JudgeResult> {
    signal?.throwIfAborted();
    if (this.remote.available && Date.now() >= this.retryRemoteAt) {
      const result = await this.remote.run(req, signal);
      signal?.throwIfAborted();
      // WA/CE/RE/TLE are valid judgments too. Never rerun a real grade to get a better score.
      if (result.status === "judged") { this.retryRemoteAt = 0; return { ...result, source: "remote" }; }
      if (result.status === "error" && !result.retryable) return result;
      this.retryRemoteAt = Date.now() + 30_000;
    }
    const result = await this.local.run(req, signal);
    return result.status === "judged" ? { ...result, source: "local" } : result;
  }
  async execute(req: ExecuteRequest, signal?: AbortSignal): Promise<ExecuteResult> {
    if (this.remote.execute && this.remote.available && Date.now() >= this.retryRemoteAt) {
      const result = await this.remote.execute(req, signal);
      signal?.throwIfAborted();
      if (result.status === "executed") { this.retryRemoteAt = 0; return { ...result, source: "remote" }; }
      if (result.status === "error" && !result.retryable) return result;
      this.retryRemoteAt = Date.now() + 30_000;
    }
    const result = await this.local.execute!(req, signal);
    return result.status === "executed" ? { ...result, source: "local" } : result;
  }
}

let judge: Judge | null = null;

export function getJudge(): Judge {
  if (judge) return judge;
  const provider = process.env.JUDGE_PROVIDER ?? "none";
  const localUrl = process.env.JUDGE_LOCAL_URL;
  const localTimeout = z.coerce.number().int().min(1000).max(300_000).parse(process.env.JUDGE_LOCAL_TIMEOUT_MS ?? 180_000);
  const remoteTimeout = z.coerce.number().int().min(100).max(300_000).parse(process.env.JUDGE_REMOTE_TIMEOUT_MS ?? (localUrl ? 8000 : 70_000));
  const remote = provider === "http" && process.env.JUDGE_URL ? new HttpJudge(process.env.JUDGE_URL, process.env.JUDGE_TOKEN, remoteTimeout) : new NullJudge();
  if (localUrl) {
    const url = new URL(localUrl);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol !== "http:" || url.username || url.password || url.search || url.hash) {
      throw new Error("JUDGE_LOCAL_URL must be an HTTP loopback URL without credentials, query or fragment");
    }
    const token = z.string().min(32).parse(process.env.JUDGE_LOCAL_TOKEN);
    judge = new FailoverJudge(remote, new HttpJudge(localUrl, token, localTimeout));
  } else judge = remote;
  return judge;
}

/** For tests: replace the configured judge. */
export function setJudgeForTesting(j: Judge | null) {
  judge = j;
}

/** Grade from a judge run (score = share of passed cases), or null when the answer stays self-assessed. */
export async function judgeCode(req: JudgeRequest, mode: "acm" | "oi" = "oi"): Promise<{ correct: boolean; score: number } | null> {
  const j = getJudge();
  if (!j.available || !req.code.trim()) return null;
  const r = await j.run(req);
  return r.status === "judged" ? codingScore(r.passed, r.total, mode) : null;
}
