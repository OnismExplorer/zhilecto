import type { ActionResult } from "@/lib/result";
import type { JudgeProgress } from "./progress";

/**
 * What /api/judge answers with: lines of JSON while the judge works, the last one the result.
 *
 *   {"progress":{"done":120,"total":600}}
 *   {"result":{"ok":true,"data":…}}
 *
 * Empty lines keep proxies from closing a quiet connection. Dates survive the trip, as they do in
 * the answer of a server action.
 */
export type JudgeLine = { progress: JudgeProgress } | { result: ActionResult<unknown> };

const DATE = "$date";

export function encodeLine(line: JudgeLine): string {
  return `${JSON.stringify(line, function (this: Record<string, unknown>, key, value) {
    return this[key] instanceof Date ? { [DATE]: value } : value;
  })}\n`;
}

export function decodeLine(text: string): JudgeLine | null {
  if (!text.trim()) return null;
  return JSON.parse(text, (_, value) => (value && typeof value === "object" && typeof value[DATE] === "string" && Object.keys(value).length === 1 ? new Date(value[DATE]) : value));
}

/** The lines of a response body, however it was cut into chunks. */
export async function* judgeLines(body: ReadableStream<Uint8Array>): AsyncGenerator<JudgeLine> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = done ? "" : lines.pop()!;
      for (const text of lines) {
        const line = decodeLine(text);
        if (line) yield line;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}
