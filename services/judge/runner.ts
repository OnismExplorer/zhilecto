import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { readBodyLimited } from "../../src/lib/request-body";
import { decodeOutput, judgeOutcomes, JudgeFailure, restOfCases, said, withRest, type Catalog, type ExecOutcome, type RunResult, type Submission } from "./contracts";

const token = z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
const createdSchema = z.array(z.object({ token }));
const resultsSchema = z.object({ submissions: z.array(z.object({
  token,
  status_id: z.number().int().min(1).max(14),
  stdout: z.string().max(100000).nullable().optional(),
  // Shown with the verdict: what the compiler or the program said, and Judge0's own reason.
  stderr: z.string().max(200000).nullable().optional(),
  compile_output: z.string().max(400000).nullable().optional(),
  message: z.string().max(4000).nullable().optional(),
  time: z.string().max(20).nullable().optional(),
})) });

// Judge0 accepts at most 20 submissions per batch request by default (MAX_SUBMISSION_BATCH_SIZE).
const BATCH = 20;
/** Cases handed to Judge0 at a time: its queue takes 100 by default (MAX_QUEUE_SIZE), for everybody. */
const ROUND = 60;
const decode = (encoded?: string | null) => (encoded ? Buffer.from(encoded.replace(/\s/g, ""), "base64").toString("utf8").replace(/[^\P{Cc}\n\t]/gu, "") : "");

export type RunnerOptions = { url: string; token?: string; timeoutMs?: number; pollMs?: number; fetch?: typeof fetch };

/** Judges submissions on Judge0; `execute` returns what the program printed for each input. */
export function createRunner(options: RunnerOptions) {
  const execute = createExecutor(options);
  const run = async (request: Submission, problem: Catalog[string], signal?: AbortSignal): Promise<RunResult> => judgeOutcomes(await execute(request, problem, signal), problem);
  return Object.assign(run, { execute });
}

/** The only execution boundary is Judge0. No eval, vm, child process, or submitted commands here. */
export function createExecutor(options: RunnerOptions) {
  const base = new URL(options.url.endsWith("/") ? options.url : options.url + "/");
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("JUDGE0_URL must be an HTTP(S) base URL without credentials, query or fragment");
  }
  const fetcher = options.fetch ?? fetch;
  return async (request: Submission, problem: Catalog[string], signal?: AbortSignal): Promise<ExecOutcome[]> => {
    if (request.language === "mysql") throw new JudgeFailure(422, "Judge0 没有 MySQL：MySQL 题需要本地 Docker 判题服务");
    const languageId = problem.languages[request.language];
    if (!Object.hasOwn(problem.languages, request.language)) throw new JudgeFailure(422, "此题不支持该编程语言");
    const deadline = AbortSignal.timeout(options.timeoutMs ?? 60_000);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    async function call(path: string, body?: unknown): Promise<unknown> {
      const response = await fetcher(new URL(path, base), {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", ...(options.token ? { "X-Auth-Token": options.token } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: combined, redirect: "error",
      });
      if (!response.ok) throw new JudgeFailure(502, "执行服务暂时不可用");
      return JSON.parse(Buffer.from(await readBodyLimited(response, 8_000_000)).toString("utf8"));
    }
    /** Runs some of the cases, all at once as far as Judge0 has workers. */
    async function round(cases: Catalog[string]["cases"]): Promise<ExecOutcome[]> {
      const groups: Catalog[string]["cases"][] = [];
      for (let i = 0; i < cases.length; i += BATCH) groups.push(cases.slice(i, i + BATCH));
      const tokenGroups: string[][] = [];
      for (const group of groups) {
        const created = createdSchema.parse(await call("submissions/batch?base64_encoded=true", {
          submissions: group.map((test) => ({
            language_id: languageId,
            source_code: Buffer.from(request.code).toString("base64"),
            stdin: Buffer.from(test.stdin).toString("base64"),
            cpu_time_limit: problem.cpuSeconds, wall_time_limit: problem.wallSeconds,
            memory_limit: problem.memoryKb, max_file_size: 64,
            max_processes_and_or_threads: 60, number_of_runs: 1,
            enable_network: false, redirect_stderr_to_stdout: false,
            // Expected answers stay here, outside the sandbox and Judge0 records.
          })),
        }));
        if (created.length !== group.length) throw new Error("Invalid tokens");
        tokenGroups.push(created.map((s) => s.token));
      }
      const tokens = tokenGroups.flat();
      if (tokens.length !== cases.length || new Set(tokens).size !== tokens.length) throw new Error("Invalid tokens");
      for (;;) {
        const submissions: z.infer<typeof resultsSchema>["submissions"] = [];
        for (const group of tokenGroups) {
          const query = new URLSearchParams({ tokens: group.join(","), base64_encoded: "true", fields: "token,status_id,stdout,stderr,compile_output,message,time" });
          submissions.push(...resultsSchema.parse(await call(`submissions/batch?${query}`)).submissions);
        }
        const byToken = new Map(submissions.map((s) => [s.token, s]));
        if (submissions.length !== tokens.length || byToken.size !== tokens.length || tokens.some((t) => !byToken.has(t))) throw new Error("Incomplete results");
        if (submissions.some((s) => s.status_id >= 13)) throw new JudgeFailure(502, "执行服务内部错误，请重试");
        if (submissions.some((s) => s.status_id <= 2)) {
          await delay(options.pollMs ?? 250, undefined, { signal: combined });
          continue;
        }
        return tokens.map((t): ExecOutcome => {
          const result = byToken.get(t)!;
          const seconds = Number(result.time ?? NaN);
          const time = Number.isFinite(seconds) ? Math.round(seconds * 1000) : undefined;
          if (result.status_id === 6) return { verdict: "CE", ...said(decode(result.compile_output) || decode(result.message), undefined, "start") };
          const stderr = decode(result.stderr);
          if (result.status_id === 5) return { verdict: "TLE", ...said(stderr, time) };
          if (result.status_id >= 7) return { verdict: "RE", ...said([stderr.trim(), decode(result.message).trim()].filter(Boolean).join("\n"), time) };
          // 3 Accepted; 4 (Wrong Answer) needs expected_output, which is never sent.
          return { ...decodeOutput((result.stdout ?? "").replace(/\s/g, "")), ...said(stderr, time) };
        });
      }
    }
    try {
      const total = problem.cases.length, budget = request.budgetMs, started = Date.now();
      const ran: ExecOutcome[] = [];
      while (ran.length < total && !restOfCases(ran)) {
        let size = ROUND;
        if (budget !== undefined) {
          // A small round first: it tells whether the code compiles, and how fast Judge0 is. The next ones
          // take what fits in the time left, and what two workers finish even if every case runs out of time.
          const used = Date.now() - started;
          size = ran.length ? Math.min(ROUND, Math.max(10, Math.floor(90 / problem.cpuSeconds)), Math.floor(((budget - used) / Math.max(1, used)) * ran.length)) : 10;
          if (size < 1) break;
        }
        ran.push(...await round(problem.cases.slice(ran.length, ran.length + size)));
      }
      return budget === undefined ? withRest(ran, total) : ran;
    } catch (error) {
      if (error instanceof JudgeFailure) throw error;
      if (combined.aborted) throw new JudgeFailure(504, "判题等待超时，请重试");
      throw new JudgeFailure(502, "执行服务响应无效或连接失败");
    }
  };
}
