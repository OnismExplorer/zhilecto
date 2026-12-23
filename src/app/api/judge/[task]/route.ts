import { submitExamAction } from "@/features/exams/actions";
import { runCodeAction, submitCodeAction } from "@/features/practice/actions";
import { jsonError, sameOrigin } from "@/lib/http";
import { watchJudge } from "@/lib/judge/progress";
import { encodeLine, type JudgeLine } from "@/lib/judge/stream";
import { BodyLimitError, readBodyLimited } from "@/lib/request-body";
import type { ActionResult } from "@/lib/result";

/**
 * Actions that wait for the judge service, which may take minutes over a thousand cases: the same
 * functions the pages could call, answering with a stream that says how far the judge is (see
 * src/lib/judge/stream.ts). They check the session and the input themselves. Closing the connection
 * stops the judge, and records nothing; an exam is still handed in.
 */
const TASKS = {
  "practice-run": { run: runCodeAction, stoppable: true },
  "practice-submit": { run: submitCodeAction, stoppable: true },
  "exam-submit": { run: (input: { examId: string; timeUp?: boolean; judged?: unknown }) => submitExamAction(input.examId, input.timeUp, input.judged), stoppable: false },
} as const;
const BODY_LIMIT = 16 * 1024 * 1024;
const KEEP_ALIVE_MS = 10_000;

export async function POST(request: Request, { params }: RouteContext<"/api/judge/[task]">) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效");
  const { task: name } = await params;
  if (!Object.hasOwn(TASKS, name)) return jsonError(404, "NOT_FOUND", "接口不存在。");
  const task = TASKS[name as keyof typeof TASKS];
  let input: never;
  try {
    input = JSON.parse(Buffer.from(await readBodyLimited(request, BODY_LIMIT)).toString("utf8")) as never;
  } catch (error) {
    if (error instanceof BodyLimitError) return jsonError(413, "VALIDATION", "提交内容过大");
    if (error instanceof SyntaxError) return jsonError(400, "VALIDATION", "请求格式无效");
    throw error;
  }
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  request.signal.addEventListener("abort", stop);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const line = (value: JudgeLine) => send(encodeLine(value));
      const alive = setInterval(() => send("\n"), KEEP_ALIVE_MS);
      try {
        const run = task.run as (input: unknown) => Promise<ActionResult<unknown>>;
        line({ result: await watchJudge({ report: (progress) => line({ progress }), ...(task.stoppable ? { signal: stopped.signal } : {}) }, () => run(input)) });
      } finally {
        clearInterval(alive);
        request.signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel: stop,
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
