import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { generateCode, modelProfile, sameModel } from "@/features/ai-coding/generation";

let server: Server | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  if (server) await new Promise<void>((resolve) => { server!.close(() => resolve()); server!.closeAllConnections(); });
  server = undefined;
});
async function provider(output: string, options: { status?: number; model?: string; reason?: string } = {}) {
  const calls: Record<string, unknown>[] = [];
  server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    calls.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(options.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(options.status ? { type: "error", error: { type: "api_error", message: "unavailable" } } : {
      id: "msg_test", type: "message", role: "assistant", model: options.model ?? "fixed-test-model", stop_reason: options.reason ?? "end_turn", stop_sequence: null,
      content: [{ type: "text", text: output }], usage: { input_tokens: 12, output_tokens: 20 },
    }));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  vi.stubEnv("AI_CODING_MODEL", "fixed-test-model"); vi.stubEnv("AI_CODING_API_KEY", "fake-test-key");
  vi.stubEnv("AI_CODING_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return calls;
}
it("sends only the prompt and allowed starter, with no model fallback or automatic retry", async () => {
  const calls = await provider(JSON.stringify({ code: "print(input())" }));
  const result = await generateCode(modelProfile(), "Echo one line", "python", "# starter", AbortSignal.timeout(5000));
  expect(result).toMatchObject({ code: "print(input())", inputTokens: 12, outputTokens: 20 });
  expect(calls).toHaveLength(1);
  expect(calls[0].messages).toEqual([{ role: "user", content: JSON.stringify({ prompt: "Echo one line", starter: "# starter" }) }]);
  expect(calls[0]).not.toHaveProperty("fallbacks"); expect(calls[0].max_tokens).toBe(8192);
});
it.each(["not json", "```python\nprint(1)\n```", "{\"code\":\"\"}"])("treats malformed output as a valid failed generation: %s", async (output) => {
  await provider(output);
  expect(await generateCode(modelProfile(), "hello", "python", "", AbortSignal.timeout(5000))).toMatchObject({ code: null, problem: expect.stringContaining("JSON"), outputTokens: 20 });
});
it("reads the JSON answer inside a Markdown fence, and names a truncated answer", async () => {
  await provider('```json\n{"code":"print(1)","note":"extra"}\n```');
  expect(await generateCode(modelProfile(), "hello", "python", "", AbortSignal.timeout(5000))).toMatchObject({ code: "print(1)" });
  await new Promise<void>((resolve) => { server!.close(() => resolve()); server!.closeAllConnections(); });
  await provider('{"code":"print(', { reason: "max_tokens" });
  expect(await generateCode(modelProfile(), "hello", "python", "", AbortSignal.timeout(5000))).toMatchObject({ code: null, problem: expect.stringContaining("8192") });
});
it("asks for functions only when the question calls them", async () => {
  const calls = await provider('{"code":"def add(a, b): return a + b"}');
  await generateCode(modelProfile(), "add", "python", "", AbortSignal.timeout(5000), undefined, "function");
  await generateCode(modelProfile(), "add", "python", "", AbortSignal.timeout(5000));
  expect(JSON.stringify(calls[0].system)).toContain("do not read standard input");
  expect(JSON.stringify(calls[1].system)).toContain("using standard input/output");
  await generateCode(modelProfile(), "add", "java", "class Solution {}", AbortSignal.timeout(5000), undefined, "function");
  expect(JSON.stringify(calls[2].system)).toContain("public methods of class Solution");
});
it.each([
  ["gpt-x", "gpt-x-2026-01-31", true], ["claude-y-latest", "claude-y-20260131", true], ["models/gemini-z", "gemini-z-001", true], ["vendor/m-1", "m-1", true],
  ["gpt-x", "gpt-x-mini", false], ["claude-y-4", "claude-y-4-5", false], ["gpt-x-2026-01-31", "gpt-x-2026-02-28", false], ["gpt-x-2026-01-31", "gpt-x", false],
])("a request for %s answered by %s: %s", (asked, answered, same) => {
  expect(sameModel(asked, answered)).toBe(same);
});
it("does not silently retry a provider outage", async () => {
  const calls = await provider("", { status: 503 });
  await expect(generateCode(modelProfile(), "hello", "python", "", AbortSignal.timeout(5000))).rejects.toMatchObject({ status: 503 });
  expect(calls).toHaveLength(1);
});
it("rejects an unexpected model instead of mixing scores", async () => {
  await provider('{"code":"print(1)"}', { model: "different-model" });
  await expect(generateCode(modelProfile(), "hello", "python", "", AbortSignal.timeout(5000))).rejects.toMatchObject({ status: 503 });
});
