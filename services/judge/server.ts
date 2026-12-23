import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { JudgeFailure, requestSchema, type Catalog, type Execute, type RunResult, type Submission } from "./contracts";
import { taskHash } from "./task-hash";

type Run = (request: Submission, problem: Catalog[string], signal: AbortSignal) => Promise<RunResult>;
type Options = { token: string; catalog: Catalog; run: Run; execute?: Execute; maxConcurrent?: number; socketTimeoutMs?: number; allowInlineTasks?: boolean };

/**
 * POST /run judges a submission. POST /execute (website tasks only) runs it on the task's inputs
 * and returns what it printed, so authors can generate expected outputs from a reference solution;
 * catalog answers are never involved.
 */
export function createJudgeServer({ token, catalog, run, execute, maxConcurrent = 2, socketTimeoutMs = 75_000, allowInlineTasks = false }: Options) {
  if (token.length < 32) throw new Error("JUDGE_SERVICE_TOKEN must have at least 32 characters");
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 16) throw new Error("Invalid concurrency");
  const hash = (s: string) => createHash("sha256").update(s).digest();
  const expectedAuth = hash(`Bearer ${token}`);
  let active = 0;
  function send(response: ServerResponse, status: number, value: unknown) {
    if (response.destroyed) return;
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(value));
  }
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.method === "GET" && request.url === "/healthz") return send(response, 200, { status: "ok" });
    if (!timingSafeEqual(hash(request.headers.authorization ?? ""), expectedAuth)) return send(response, 401, { message: "未授权" });
    if (request.method !== "POST" || (request.url !== "/run" && request.url !== "/execute")) return send(response, 404, { message: "接口不存在" });
    const executing = request.url === "/execute";
    if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") return send(response, 415, { message: "需要 JSON 请求" });
    if (active >= maxConcurrent) return send(response, 429, { message: "判题繁忙，请稍后重试" });
    active++;
    const controller = new AbortController();
    const abort = () => { if (!response.writableEnded) controller.abort(); };
    response.on("close", abort);
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      const bodyLimit = allowInlineTasks ? 2_000_000 : 450000;
      if (Number(request.headers["content-length"]) > bodyLimit) throw new JudgeFailure(413, "代码请求过大");
      // Do not trust Content-Length: enforce a byte cap while consuming chunked requests too.
      for await (const chunk of request) {
        size += chunk.length;
        if (size > bodyLimit) { send(response, 413, { message: "代码请求过大" }); request.destroy(); return; }
        chunks.push(Buffer.from(chunk));
      }
      let json: unknown;
      try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new JudgeFailure(400, "JSON 格式无效"); }
      const parsed = requestSchema.safeParse(json);
      if (!parsed.success) throw new JudgeFailure(400, "判题请求格式无效");
      if (parsed.data.task && !allowInlineTasks) throw new JudgeFailure(403, "此服务未启用网站题目配置");
      if (executing) {
        if (!allowInlineTasks || !execute) throw new JudgeFailure(403, "此服务未启用网站题目配置");
        if (!parsed.data.task) throw new JudgeFailure(400, "运行需要提供输入");
        return send(response, 200, { results: await execute(parsed.data, parsed.data.task, controller.signal) });
      }
      if (!parsed.data.task && !Object.hasOwn(catalog, parsed.data.questionId)) throw new JudgeFailure(404, "此题尚未配置测试用例");
      const problem = parsed.data.task ?? catalog[parsed.data.questionId];
      const hash = taskHash(problem);
      if (parsed.data.taskHash && parsed.data.taskHash !== hash) throw new JudgeFailure(409, "测试用例版本已变更，请重新提交评测");
      send(response, 200, { ...await run(parsed.data, problem, controller.signal), taskHash: hash });
    } catch (error) {
      send(response, error instanceof JudgeFailure ? error.status : 500, { message: error instanceof JudgeFailure ? error.message : "判题服务内部错误" });
    } finally {
      active--;
      response.off("close", abort);
    }
  }
  const server = createServer((req, res) => { void handle(req, res); });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.timeout = socketTimeoutMs;
  server.maxHeadersCount = 30;
  return server;
}
