import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { decodeOutput, judgeOutcomes, JudgeFailure, restOfCases, said, TIMEOUTS_TO_STOP, withRest, type Catalog, type ExecOutcome, type RunResult, type Submission } from "./contracts";

const LANGUAGES = new Set(["java", "cpp", "c", "python", "javascript", "typescript", "go", "rust", "shell"]);
const outputSchema = z.object({ case: z.number().int().nonnegative(), verdict: z.enum(["OK", "CE", "RE", "TLE", "OLE"]), stdout: z.string().max(90000), message: z.string().max(5000).optional(), timeMs: z.number().int().nonnegative().optional() }).strict();
export type CommandResult = { code: number | null; stdout: Buffer; stderr: Buffer };
export type Command = (args: string[], input?: string, signal?: AbortSignal, outputLimit?: number) => Promise<CommandResult>;

/** Fixed docker binary + argv, no host shell and no host execution of submitted code. */
export const dockerCommand: Command = (args, input, signal, outputLimit = 160000) => new Promise((resolve, reject) => {
  const child = spawn("docker", args, { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const stdout: Buffer[] = [], stderr: Buffer[] = [];
  let size = 0;
  let error: Error | undefined;
  // `docker run` passes SIGTERM on to the container, whose first process ignores it, and waits for
  // that to end by itself: only SIGKILL ends the CLI now (the container is then removed by name).
  const end = (reason: string) => { error ??= new Error(reason); child.kill("SIGKILL"); };
  const stop = () => end("Docker command aborted");
  const collect = (target: Buffer[]) => (chunk: Buffer) => {
    size += chunk.length;
    if (size > outputLimit) end("Docker response too large");
    else target.push(chunk);
  };
  child.stdout.on("data", collect(stdout)); child.stderr.on("data", collect(stderr));
  child.on("error", (e) => { error = e; });
  child.stdin.on("error", () => { /* early container exit; close reports its status */ });
  signal?.addEventListener("abort", stop, { once: true });
  if (signal?.aborted) stop();
  child.on("close", (code) => {
    signal?.removeEventListener("abort", stop);
    if (error) reject(error); else resolve({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) });
  });
  child.stdin.end(input);
});

type Cleanup = { attempts: number; timeoutMs: number; delayMs: number; resweepMs: number[] };
type Options = { image?: string; timeoutMs?: number; command?: Command; containerTimeoutMs?: number; cleanup?: Partial<Cleanup> };

/** How long one container goes on starting cases when the request sets no budget. */
const CONTAINER_SECONDS = 100;
/** What a container may print: a few megabytes of outcomes (the worker stops there) and one more case. */
const REPLY_LIMIT = 5_000_000;

/**
 * Removing a container, by its exact name only. A stalled Docker CLI or daemon gets a few
 * bounded retries. When the `docker run` CLI had to be killed, the daemon may still be creating
 * the container ("No such container" now, a Created container later), so that name is removed
 * again a few times afterwards (timers do not keep the process alive).
 */
const CLEANUP: Cleanup = { attempts: 3, timeoutMs: 10_000, delayMs: 1_000, resweepMs: [10_000, 60_000, 300_000] };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** true once the name is gone (removed, or never there). */
async function removeExact(command: Command, name: string, c: Cleanup): Promise<boolean> {
  for (let attempt = 0; attempt < c.attempts; attempt++) {
    if (attempt) await pause(c.delayMs * attempt);
    try {
      const result = await command(["rm", "--force", name], undefined, AbortSignal.timeout(c.timeoutMs));
      if (result.code === 0 || result.stderr.toString().includes("No such container")) return true;
    } catch {
      // The CLI hung past its timeout or could not start: try again.
    }
  }
  return false;
}

function resweep(command: Command, name: string, c: Cleanup) {
  for (const ms of c.resweepMs) setTimeout(() => void removeExact(command, name, { ...c, attempts: 1 }), ms).unref?.();
}

/** Judges submissions in local containers; `execute` returns what the program printed for each input. */
export function createDockerRunner(options: Options = {}) {
  const execute = createDockerExecutor(options);
  const run = async (req: Submission, problem: Catalog[string], signal?: AbortSignal): Promise<RunResult> => judgeOutcomes(await execute(req, problem, signal), problem, "本地 ");
  return Object.assign(run, { execute });
}

export function createDockerExecutor(options: Options = {}) {
  const image = options.image ?? "zhilecto-judge-local:1";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,240}$/.test(image)) throw new Error("Invalid local judge image");
  const command = options.command ?? dockerCommand;
  const cleanup = { ...CLEANUP, ...options.cleanup };

  /**
   * Runs the next cases in one fresh container (compiled once there), and returns the outcomes of
   * as many as it got to: at least one.
   */
  async function container(req: Submission, problem: Catalog[string], from: number, seconds: number, combined: AbortSignal): Promise<ExecOutcome[]> {
    const name = `zhilecto-judge-${randomUUID()}`;
    const inputs = problem.cases.slice(from).map((c) => c.stdin);
    // The worker holds the program to the question's memory; the container has room for the compiler and runtime too.
    const memory = String(Math.max(problem.memoryKb + 192 * 1024, 448 * 1024) * 1024);
    // Whether this container failed, and whether the docker CLI itself was cut off (aborted or crashed).
    let failed = false, interrupted = false;
    // Whole milliseconds: AbortSignal.timeout() refuses 34995.00000000001.
    const limit = options.containerTimeoutMs ?? Math.ceil((15 + seconds + problem.wallSeconds + 15) * 1000);
    try {
      // No workspace mounts, Docker socket, host env or answers.
      const args = ["run", "--rm", "--pull=never", "--name", name, "--label", "zhilecto.judge=local",
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges:true",
        "--user=10001:10001", "--pids-limit=64", "--cpus=1", `--memory=${memory}`, `--memory-swap=${memory}`,
        "--ulimit=nofile=128:128", "--log-driver=none", "--ipc=none",
        // Docker client proxy defaults can contain credentials; clear them for submitted code.
        ...["HTTP_PROXY", "HTTPS_PROXY", "FTP_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "ftp_proxy", "all_proxy", "no_proxy"].map((key) => `--env=${key}=`),
        "--tmpfs=/work:rw,exec,nosuid,nodev,size=192m,uid=10001,gid=10001,mode=700",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m,uid=10001,gid=10001,mode=700",
        "-i", image];
      const own = AbortSignal.any([combined, AbortSignal.timeout(limit)]);
      const result = await command(args, JSON.stringify({ code: req.code, language: req.language, inputs, seconds, stopAfterTimeouts: from ? 0 : TIMEOUTS_TO_STOP,
        cpuSeconds: problem.cpuSeconds, wallSeconds: problem.wallSeconds, memoryKb: problem.memoryKb }), own, REPLY_LIMIT).catch((error: unknown) => {
        interrupted = true;
        // This container's own limit (not the whole request's): say so rather than blame the image.
        if (own.aborted && !combined.aborted) throw new JudgeFailure(504, `本地判题容器 ${Math.round(limit / 1000)} 秒内没有运行完，Docker 可能过慢或卡住`);
        throw error;
      });
      if (result.code !== 0 && result.code !== 137) throw new JudgeFailure(503, "本地执行器异常，请检查 Docker 和判题镜像");
      // One line per case, each ended by a newline (a killed container may leave part of one).
      const lines = result.stdout.toString("utf8").split("\n").slice(0, -1).map((line) => outputSchema.parse(JSON.parse(line)));
      if (lines.length > inputs.length || lines.some((line, i) => line.case !== i)) throw new Error("Outcomes out of order");
      const outcomes = lines.map((out): ExecOutcome => ({ ...(out.verdict === "OK" ? decodeOutput(out.stdout) : { verdict: out.verdict }), ...said(out.message, out.timeMs) }));
      // A cgroup OOM or submitted program killing its own container is a failed execution of the case it was at.
      if (result.code === 137 && outcomes.length < inputs.length) outcomes.push({ verdict: "RE", message: `超出内存限制（${Math.round(problem.memoryKb / 1024)} MiB）` });
      if (!outcomes.length) throw new Error("No outcome");
      return outcomes;
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Killing a Docker CLI doesn't kill its container. Always explicitly remove this exact name.
      const gone = await removeExact(command, name, cleanup);
      if (interrupted || !gone) resweep(command, name, cleanup);
      // Cases that already failed keep their own error; only a clean run reports a failed cleanup.
      if (!gone && !failed) throw new JudgeFailure(503, "本地判题容器未能清理，请检查 Docker 是否卡住");
    }
  }

  return async (req: Submission, problem: Catalog[string], signal?: AbortSignal): Promise<ExecOutcome[]> => {
    if (!LANGUAGES.has(req.language) || !Object.hasOwn(problem.languages, req.language)) throw new JudgeFailure(422, "本地判题不支持此题的编程语言");
    const deadline = AbortSignal.timeout(options.timeoutMs ?? 150_000);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const until = Date.now() + (req.budgetMs ?? Infinity);
    const ran: ExecOutcome[] = [];
    try {
      // Normally one container: another when the last one ran out of memory, time or room for its answer.
      while (ran.length < problem.cases.length && !restOfCases(ran) && (!ran.length || Date.now() < until)) {
        combined.throwIfAborted();
        ran.push(...await container(req, problem, ran.length, req.budgetMs === undefined ? CONTAINER_SECONDS : Math.max(0, until - Date.now()) / 1000, combined));
      }
      return req.budgetMs === undefined ? withRest(ran, problem.cases.length) : ran;
    } catch (error) {
      if (combined.aborted) throw new JudgeFailure(504, "本地判题等待超时或已取消");
      if (error instanceof JudgeFailure) throw error;
      throw new JudgeFailure(503, "本地判题失败，请检查 Docker、镜像和资源配额");
    }
  };
}

/** Fail startup rather than pull an image or silently run on a backend without resource controls. */
export async function checkDocker(image: string) {
  const deadline = AbortSignal.timeout(15_000);
  // Request only server fields; dumping the entire CLI info also probes unrelated client plugins.
  const info = await dockerCommand(["info", "--format", "{{.OSType}} {{.MemoryLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}"], undefined, deadline);
  if (info.code !== 0) throw new JudgeFailure(503, "Docker 引擎不可用，请启动 Docker Desktop / Docker Engine");
  if (info.stdout.toString().trim() !== "linux true true true") throw new JudgeFailure(503, "本地判题需要支持内存、PID 和 CPU 限制的 Linux Docker 引擎");
  const inspect = await dockerCommand(["image", "inspect", image, "--format", "{{.Id}}"], undefined, deadline);
  if (inspect.code !== 0) throw new JudgeFailure(503, "本地判题镜像不存在，请先联网运行 npm run judge:build，或导入离线镜像");
}
