import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { generateStructured } from "@/features/ai/client";
import { requestModel } from "@/features/ai/provider";
import { MODEL_PROTOCOLS, type ModelProtocol } from "@/features/ai/protocol";
import { configuredModelProfile, generateCode } from "@/features/ai-coding/generation";

let server: Server | undefined;
afterEach(async () => {
  if (server) await new Promise<void>((resolve) => { server!.close(() => resolve()); server!.closeAllConnections(); });
  server = undefined;
});
type Options = { text?: string; stop?: "complete" | "refusal" | "truncated"; status?: number; model?: string; raw?: unknown; redirect?: boolean };
async function provider(protocol: ModelProtocol, options: Options = {}) {
  const calls: { path: string; headers: Record<string, string | string[] | undefined>; body: Record<string, unknown> }[] = [];
  const text = options.text ?? '{"code":"print(input())"}';
  const model = options.model ?? "fixed-model";
  const stop = options.stop ?? "complete";
  const bodies: Record<ModelProtocol, unknown> = {
    anthropic: { id: "msg-test", type: "message", role: "assistant", model, stop_reason: { complete: "end_turn", refusal: "refusal", truncated: "max_tokens" }[stop], stop_sequence: null,
      content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 20 } },
    openai: { model, choices: [{ finish_reason: stop === "truncated" ? "length" : "stop", message: { content: text, refusal: stop === "refusal" ? "declined" : null } }], usage: { prompt_tokens: 10, completion_tokens: 20 } },
    "openai-compatible": { model, choices: [{ finish_reason: { complete: "stop", refusal: "content_filter", truncated: "length" }[stop], message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 20 } },
    "openai-responses": { model, status: stop === "truncated" ? "incomplete" : "completed", incomplete_details: stop === "truncated" ? { reason: "max_output_tokens" } : null,
      output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: stop === "refusal" ? "refusal" : "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 20 } },
    gemini: { modelVersion: model, candidates: [{ finishReason: { complete: "STOP", refusal: "SAFETY", truncated: "MAX_TOKENS" }[stop], content: {
      parts: [{ thought: true, text: "private reasoning" }, { text }],
    } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 18, thoughtsTokenCount: 2 } },
  };
  server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    calls.push({ path: req.url!, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString()) });
    if (options.redirect) { res.writeHead(307, { Location: "/redirected" }); res.end(); return; }
    res.writeHead(options.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(options.raw ?? bodies[protocol]));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const config = { provider: protocol, apiKey: "secret-test-key", model: "fixed-model", baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}${protocol === "anthropic" ? "" : "/api/v1"}` };
  return { config, calls };
}
const input = { system: 'Return JSON {"code":"source"}.', user: "the user's prompt", maxTokens: 8192 };

describe.each(MODEL_PROTOCOLS)("%s provider", (protocol) => {
  it("sends pictures in the protocol's own shape, before the text", async () => {
    const { config, calls } = await provider(protocol);
    await requestModel(config, { ...input, images: [{ mime: "image/jpeg", data: "QUJD" }] });
    const url = "data:image/jpeg;base64,QUJD";
    const sent = calls[0].body as { messages?: { role: string; content: unknown }[]; input?: unknown; contents?: unknown };
    if (protocol === "anthropic") expect(sent.messages).toEqual([{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } }, { type: "text", text: input.user }] }]);
    else if (protocol === "gemini") expect(sent.contents).toEqual([{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: "QUJD" } }, { text: input.user }] }]);
    else if (protocol === "openai-responses") expect(sent.input).toEqual([{ role: "user", content: [{ type: "input_image", image_url: url }, { type: "input_text", text: input.user }] }]);
    else expect(sent.messages!.at(-1)).toEqual({ role: "user", content: [{ type: "image_url", image_url: { url } }, { type: "text", text: input.user }] });
  });
  it("a refused picture is explained", async () => {
    const { config } = await provider(protocol, { status: 400 });
    await expect(generateStructured(config, "s", "u", z.object({}), undefined, [{ mime: "image/png", data: "QQ==" }])).rejects.toThrow("不能识别图片");
  });
  it("sends the correct protocol, credentials and token budget without leaking reasoning", async () => {
    const { config, calls } = await provider(protocol);
    expect(await requestModel(config, input)).toEqual({ text: '{"code":"print(input())"}', model: "fixed-model", stop: "complete", inputTokens: 10, outputTokens: 20 });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.body).not.toHaveProperty("fallbacks");
    expect(JSON.stringify(call.body)).not.toContain("secret-test-key");
    if (protocol === "anthropic") {
      expect(call.path).toBe("/v1/messages"); expect(call.headers["x-api-key"]).toBe("secret-test-key");
      expect(call.body.max_tokens).toBe(8192);
    } else if (protocol === "gemini") {
      expect(call.path).toBe("/api/v1/models/fixed-model:generateContent"); expect(call.headers["x-goog-api-key"]).toBe("secret-test-key");
      expect(call.body.generationConfig).toEqual({ maxOutputTokens: 8192, responseMimeType: "application/json" });
      expect(call.body.contents).toEqual([{ role: "user", parts: [{ text: input.user }] }]);
    } else {
      expect(call.headers.authorization).toBe("Bearer secret-test-key");
      if (protocol === "openai-responses") {
        expect(call.path).toBe("/api/v1/responses"); expect(call.body.max_output_tokens).toBe(8192);
        expect(call.body).toMatchObject({ input: input.user, instructions: input.system, store: false });
      } else {
        expect(call.path).toBe("/api/v1/chat/completions");
        expect(call.body[protocol === "openai" ? "max_completion_tokens" : "max_tokens"]).toBe(8192);
        expect(call.body).not.toHaveProperty(protocol === "openai" ? "max_tokens" : "max_completion_tokens");
        expect(call.body.messages).toEqual([{ role: "system", content: input.system }, { role: "user", content: input.user }]);
      }
    }
  });
  it.each(["refusal", "truncated"] as const)("rejects %s before accepting even schema-valid assistant output", async (stop) => {
    const { config } = await provider(protocol, { stop, text: '{"count":1}' });
    await expect(generateStructured(config, "Return JSON", "x", z.object({ count: z.number() }))).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("validates assistant JSON locally instead of trusting the provider's JSON mode", async () => {
    const { config } = await provider(protocol, { text: '{"count":"wrong type"}' });
    await expect(generateStructured(config, "Return JSON", "x", z.object({ count: z.number() }))).rejects.toMatchObject({ code: "ERROR", message: "AI 返回的内容格式不正确，请重试。" });
  });
  it("supports code generation with only the submitted prompt and allowed starter", async () => {
    const { config, calls } = await provider(protocol);
    const profile = configuredModelProfile(config);
    expect(await generateCode(profile, "echo input", "python", "# starter", AbortSignal.timeout(5000), config)).toEqual({ code: "print(input())", inputTokens: 10, outputTokens: 20 });
    expect(JSON.stringify(calls[0].body)).toContain("echo input");
    expect(JSON.stringify(calls[0].body)).toContain("# starter");
    expect(JSON.stringify(profile)).not.toContain("secret-test-key");
  });
  it("does not retry failures or expose the provider's error body", async () => {
    const { config, calls } = await provider(protocol, { status: 503, raw: { error: "secret-test-key private provider error" } });
    await expect(requestModel(config, input)).rejects.toMatchObject({ kind: "connection", message: "connection" });
    expect(calls).toHaveLength(1);
  });
});

it.each([401, 403, 429, 400])("maps HTTP %s into a safe, actionable error", async (status) => {
  const { config } = await provider("openai", { status });
  await expect(requestModel(config, input)).rejects.toMatchObject({ kind: status === 429 ? "rate_limit" : status === 400 ? "request" : "auth" });
});
it("refuses redirects without sending the key to another endpoint", async () => {
  const { config, calls } = await provider("openai", { redirect: true });
  await expect(requestModel(config, input)).rejects.toMatchObject({ kind: "connection" });
  expect(calls).toHaveLength(1);
});
it("bounds response body size", async () => {
  const { config } = await provider("openai", { text: "x".repeat(2_000_001) });
  await expect(requestModel(config, input)).rejects.toMatchObject({ kind: "response" });
});
it("rejects malformed envelopes and unexpected tool calls", async () => {
  const { config } = await provider("openai", { raw: { model: "fixed-model", choices: [{ finish_reason: "tool_calls", message: { content: null } }] } });
  await expect(requestModel(config, input)).rejects.toMatchObject({ kind: "response" });
});
it("does not reuse a code-evaluation snapshot after a protocol change", async () => {
  const { config, calls } = await provider("openai");
  const profile = configuredModelProfile({ ...config, provider: "openai-compatible" });
  await expect(generateCode(profile, "x", "python", "", AbortSignal.timeout(5000), config)).rejects.toMatchObject({ status: 503, message: "模型配置已变更，请重新提交评测" });
  expect(calls).toHaveLength(0);
});
it("rejects provider model substitutions in coding evaluation", async () => {
  const { config } = await provider("gemini", { model: "a-different-version" });
  await expect(generateCode(configuredModelProfile(config), "x", "python", "", AbortSignal.timeout(5000), config)).rejects.toMatchObject({ status: 503 });
});

describe("a rejected structured reply", () => {
  const schema = z.object({ hint_md: z.string().min(1).max(2000) });
  const rejected = async (options: Options) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { config } = await provider("anthropic", options);
      await expect(generateStructured(config, "Return JSON", "learner code", schema)).rejects.toMatchObject({ code: "ERROR", message: "AI 返回的内容格式不正确，请重试。" });
      expect(warn).toHaveBeenCalledTimes(1);
      const [label, diagnosis] = warn.mock.calls[0];
      expect(label).toBe("AI output rejected");
      const logged = JSON.stringify(diagnosis);
      for (const secret of ["secret-test-key", "127.0.0.1", "learner code", "私密提示"]) expect(logged).not.toContain(secret);
      return diagnosis;
    } finally {
      warn.mockRestore();
    }
  };

  it("logs which stage failed and the shape of the text, never the text", async () => {
    const prose = '好的，提示如下：{"hint_md":"私密提示"}';
    expect(await rejected({ text: prose })).toEqual({ provider: "anthropic", model: "fixed-model", stage: "json", chars: prose.length, shape: "prose first", issues: undefined });
    expect(await rejected({ text: '```json\n{"hint_md":"私密提示\n第二行"}\n```' })).toMatchObject({ stage: "json", shape: "fenced" });
    expect(await rejected({ text: '{"hint":"私密提示"}' })).toMatchObject({ stage: "schema", shape: "object", issues: ["hint_md: invalid_type"] });
    expect(await rejected({ text: '{"hint_md":"' + "私密提示".repeat(600) + '"}' })).toMatchObject({ stage: "schema", issues: ["hint_md: too_big"] });
  });

  it("tells an unexpected provider stop apart from the model's text", async () => {
    const raw = { id: "m", type: "message", role: "assistant", model: "fixed-model", stop_reason: "pause_turn", stop_sequence: null,
      content: [{ type: "text", text: '{"hint_md":"私密提示"}' }], usage: { input_tokens: 1, output_tokens: 1 } };
    expect(await rejected({ raw })).toMatchObject({ stage: "provider response (stop_reason=pause_turn)", chars: null, shape: null });
  });
});
