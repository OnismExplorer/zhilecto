import { afterEach, describe, expect, it, vi } from "vitest";
import { callJudge, progressText } from "@/lib/judge/client";
import { decodeLine, encodeLine, judgeLines, type JudgeLine } from "@/lib/judge/stream";

/** A response body cut into chunks of `size` bytes, wherever that falls. */
function body(text: string, size: number, breaks = false) {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at < bytes.length) controller.enqueue(bytes.slice(at, (at += size)));
      else if (breaks) controller.error(new Error("connection lost"));
      else controller.close();
    },
  });
}
const lines: JudgeLine[] = [
  { progress: { done: 1, total: 600 } },
  { progress: { done: 600, total: 600, stage: "check" } },
  { result: { ok: true, data: { at: new Date("2026-12-23T01:02:03.004Z"), text: "通过\n第二行", none: null, list: [new Date(0)] } } },
];
const text = lines.map(encodeLine).join("\n");

describe("judge stream", () => {
  it("arrives whole however it is cut, with dates and line breaks", async () => {
    for (const size of [1, 7, 10_000]) {
      const got: JudgeLine[] = [];
      for await (const line of judgeLines(body(text, size))) got.push(line);
      expect(got).toEqual(lines);
    }
    expect(decodeLine("  ")).toBeNull();
  });

  afterEach(() => void vi.unstubAllGlobals());
  const respond = (res: Response) => vi.stubGlobal("fetch", vi.fn(async () => res));
  const ndjson = { headers: { "Content-Type": "application/x-ndjson; charset=utf-8" } };

  it("tells how far the judge is and returns the action's result", async () => {
    respond(new Response(body(text, 9), ndjson));
    const seen: number[] = [];
    expect(await callJudge("practice-submit", {}, { onProgress: (p) => seen.push(p.done) })).toEqual((lines[2] as { result: unknown }).result);
    expect(seen).toEqual([1, 600]);
  });
  it("passes on a refusal, and turns a lost connection into an error result", async () => {
    respond(Response.json({ ok: false, code: "FORBIDDEN", message: "请求来源无效" }, { status: 403 }));
    expect(await callJudge("practice-submit", {})).toMatchObject({ ok: false, code: "FORBIDDEN" });
    respond(new Response(body(encodeLine(lines[0]), 5, true), ndjson));
    expect(await callJudge("practice-run", {})).toMatchObject({ ok: false, code: "ERROR" });
    respond(new Response(body(encodeLine(lines[0]), 5), ndjson));
    expect(await callJudge("practice-run", {})).toMatchObject({ ok: false, code: "ERROR" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await callJudge("practice-run", {})).toMatchObject({ ok: false, code: "ERROR" });
  });
  it("puts progress into words", () => {
    expect(progressText({ done: 3, total: 600 })).toBe("正在评测 3 / 600…");
    expect(progressText({ done: 0, total: 1 }, "运行")).toBe("正在运行…");
    expect(progressText({ done: 9, total: 20, stage: "check", answer: 2, answers: 3 })).toBe("第 2 / 3 道编程题 · 判题程序正在核对 9 / 20…");
    expect(progressText({ done: 0, total: 600, stage: "queue" })).toBe("判题服务正忙，排队中 0 / 600…");
  });
});
