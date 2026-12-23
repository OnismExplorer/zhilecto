import { NETWORK_ERROR_MESSAGE, type ActionResult } from "@/lib/result";
import type { JudgeProgress } from "./progress";
import { judgeLines } from "./stream";

type Task = "practice-run" | "practice-submit" | "exam-submit";

/**
 * Calls an action that waits for the judge service (see src/app/api/judge) and tells how far it is.
 * Never throws: a connection that breaks is an error result, like for any other action.
 */
export async function callJudge<T>(task: Task, input: unknown, { onProgress, signal }: { onProgress?: (p: JudgeProgress) => void; signal?: AbortSignal } = {}): Promise<ActionResult<T>> {
  try {
    const res = await fetch(`/api/judge/${task}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal });
    if (!res.headers.get("content-type")?.startsWith("application/x-ndjson")) return (await res.json()) as ActionResult<T>;
    for await (const line of judgeLines(res.body!)) {
      if ("result" in line) return line.result as ActionResult<T>;
      onProgress?.(line.progress);
    }
  } catch {
    /* below */
  }
  return { ok: false, code: "ERROR", message: NETWORK_ERROR_MESSAGE };
}

/** 「正在评测 120 / 600…」 */
export function progressText(p: JudgeProgress, verb = "评测"): string {
  const count = p.total > 1 ? ` ${Math.min(p.done, p.total)} / ${p.total}` : "";
  const which = p.answers && p.answers > 1 ? `第 ${p.answer} / ${p.answers} 道编程题 · ` : "";
  return `${which}${p.stage === "queue" ? "判题服务正忙，排队中" : p.stage === "check" ? "判题程序正在核对" : `正在${verb}`}${count}…`;
}
