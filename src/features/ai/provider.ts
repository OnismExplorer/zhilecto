import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { readBodyLimited } from "@/lib/request-body";
import { DEFAULT_BASE_URLS } from "./protocol";
import type { ModelConfig } from "./model-settings";

export class ModelProviderError extends Error {
  /** `detail` is for logs only: a short, content-free note such as "stop_reason=pause_turn". */
  constructor(public kind: "auth" | "rate_limit" | "request" | "connection" | "response", public detail?: string) { super(kind); }
}
/** A picture for the model to look at, base64-encoded. */
export type ModelImage = { mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string };
type ModelRequest = { system: string; user: string; images?: ModelImage[]; maxTokens: number; signal?: AbortSignal; timeoutMs?: number };
export type ModelReply = {
  text: string; model: string; inputTokens: number; outputTokens: number;
  stop: "complete" | "refusal" | "truncated";
};
const tokens = z.number().int().nonnegative().optional().default(0);
const textBlock = z.object({ type: z.string(), text: z.string().optional() });
const chatResponse = z.object({
  model: z.string().min(1),
  choices: z.array(z.object({ finish_reason: z.string(), message: z.object({
    content: z.union([z.string(), z.array(textBlock)]).nullable().optional(), refusal: z.string().nullable().optional(),
  }) })).min(1),
  usage: z.object({ prompt_tokens: tokens, completion_tokens: tokens }).optional(),
});
const responsesResponse = z.object({
  model: z.string().min(1), status: z.enum(["completed", "incomplete", "failed", "cancelled", "queued", "in_progress"]),
  output: z.array(z.object({ type: z.string(), content: z.array(textBlock).optional() })).optional().default([]),
  incomplete_details: z.object({ reason: z.string() }).nullable().optional(),
  usage: z.object({ input_tokens: tokens, output_tokens: tokens }).nullable().optional(),
});
const geminiResponse = z.object({
  modelVersion: z.string().optional(),
  candidates: z.array(z.object({ finishReason: z.string(), content: z.object({
    parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })),
  }).optional() })).optional().default([]),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z.object({ promptTokenCount: tokens, candidatesTokenCount: tokens, thoughtsTokenCount: tokens }).optional(),
});

/** A provider's own code word (a stop reason), or "other": never free text from the response. */
const token = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(v) ? v : v == null ? "none" : "other");

/** Base URLs are API prefixes: include /v1 (OpenAI) or /v1beta (Gemini). */
function endpoint(base: string, suffix: string) {
  return `${base.replace(/\/+$/, "")}/${suffix}`;
}
async function post(url: string, apiKey: string, body: unknown, signal: AbortSignal, gemini = false) {
  const response = await fetch(url, {
    method: "POST", redirect: "error", cache: "no-store", signal,
    headers: { "Content-Type": "application/json", ...(gemini ? { "x-goog-api-key": apiKey } : { Authorization: `Bearer ${apiKey}` }) },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ModelProviderError(response.status === 401 || response.status === 403 ? "auth" : response.status === 429 ? "rate_limit" : response.status >= 400 && response.status < 500 ? "request" : "connection");
  }
  try { return JSON.parse(Buffer.from(await readBodyLimited(response, 2_000_000)).toString("utf8")); }
  catch { throw new ModelProviderError("response", "body is not JSON"); }
}

/** One billable request, no silent retry, fallback model, or cross-protocol retry. */
export async function requestModel(config: ModelConfig, input: ModelRequest): Promise<ModelReply> {
  const signal = input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(input.timeoutMs ?? 120_000)]) : AbortSignal.timeout(input.timeoutMs ?? 120_000);
  const images = input.images ?? [];
  const dataUrl = (i: ModelImage) => `data:${i.mime};base64,${i.data}`;
  try {
    const base = config.baseURL || DEFAULT_BASE_URLS[config.provider];
    if (config.provider === "anthropic") {
      const response = await new Anthropic({ apiKey: config.apiKey, baseURL: base, maxRetries: 0, timeout: input.timeoutMs ?? 120_000,
        defaultHeaders: { "x-api-key": config.apiKey, Authorization: null, "anthropic-version": "2023-06-01" },
        fetch: (url, init) => fetch(url, { ...init, redirect: "error" }),
      }).messages.create({
        model: config.model, max_tokens: input.maxTokens, system: input.system, messages: [{ role: "user", content: images.length
          ? [...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mime, data: i.data } })), { type: "text" as const, text: input.user }]
          : input.user }],
      }, { signal });
      if (!["end_turn", "stop_sequence", "max_tokens", "refusal"].includes(response.stop_reason || "")) throw new ModelProviderError("response", `stop_reason=${token(response.stop_reason)}`);
      return { text: response.content.filter((b) => b.type === "text").map((b) => b.text).join(""), model: response.model,
        inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens,
        stop: response.stop_reason === "refusal" ? "refusal" : response.stop_reason === "max_tokens" ? "truncated" : "complete" };
    }
    if (config.provider === "openai" || config.provider === "openai-compatible") {
      const response = chatResponse.parse(await post(endpoint(base, "chat/completions"), config.apiKey, {
        model: config.model, messages: [{ role: "system", content: input.system }, { role: "user", content: images.length
          ? [...images.map((i) => ({ type: "image_url", image_url: { url: dataUrl(i) } })), { type: "text", text: input.user }]
          : input.user }],
        ...(config.provider === "openai" ? { max_completion_tokens: input.maxTokens, store: false } : { max_tokens: input.maxTokens }),
        response_format: { type: "json_object" },
      }, signal));
      const choice = response.choices[0];
      if (!["stop", "length", "content_filter"].includes(choice.finish_reason)) throw new ModelProviderError("response", `finish_reason=${token(choice.finish_reason)}`);
      return { text: typeof choice.message.content === "string" ? choice.message.content : (choice.message.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join(""),
        model: response.model, inputTokens: response.usage?.prompt_tokens ?? 0, outputTokens: response.usage?.completion_tokens ?? 0,
        stop: choice.message.refusal || choice.finish_reason === "content_filter" ? "refusal" : choice.finish_reason === "length" ? "truncated" : "complete" };
    }
    if (config.provider === "openai-responses") {
      const response = responsesResponse.parse(await post(endpoint(base, "responses"), config.apiKey, {
        model: config.model, instructions: input.system, input: images.length
          ? [{ role: "user", content: [...images.map((i) => ({ type: "input_image", image_url: dataUrl(i) })), { type: "input_text", text: input.user }] }]
          : input.user, max_output_tokens: input.maxTokens,
        store: false, text: { format: { type: "json_object" } },
      }, signal));
      if (response.status !== "completed" && response.status !== "incomplete") throw new ModelProviderError("response", `status=${response.status}`);
      const blocks = response.output.flatMap((item) => item.type === "message" ? item.content || [] : []);
      return { text: blocks.filter((b) => b.type === "output_text").map((b) => b.text || "").join(""), model: response.model,
        inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0,
        stop: blocks.some((b) => b.type === "refusal") || response.incomplete_details?.reason === "content_filter" ? "refusal" : response.status === "incomplete" ? "truncated" : "complete" };
    }
    if (config.provider !== "gemini") throw new ModelProviderError("request");
    const model = config.model.replace(/^models\//, "");
    const response = geminiResponse.parse(await post(endpoint(base, `models/${encodeURIComponent(model)}:generateContent`), config.apiKey, {
      systemInstruction: { parts: [{ text: input.system }] }, contents: [{ role: "user", parts: [...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text: input.user }] }],
      generationConfig: { maxOutputTokens: input.maxTokens, responseMimeType: "application/json" },
    }, signal, true));
    const candidate = response.candidates[0];
    if (!candidate && !response.promptFeedback?.blockReason) throw new ModelProviderError("response", "no candidate");
    const stopped = candidate?.finishReason;
    return { text: (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join(""), model: response.modelVersion || "",
      inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: (response.usageMetadata?.candidatesTokenCount ?? 0) + (response.usageMetadata?.thoughtsTokenCount ?? 0),
      stop: response.promptFeedback?.blockReason || (stopped !== "STOP" && stopped !== "MAX_TOKENS") ? "refusal" : stopped === "MAX_TOKENS" ? "truncated" : "complete" };
  } catch (error) {
    if (error instanceof ModelProviderError) throw error;
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) throw new ModelProviderError("auth");
    if (error instanceof Anthropic.RateLimitError) throw new ModelProviderError("rate_limit");
    if (error instanceof Anthropic.BadRequestError) throw new ModelProviderError("request");
    if (error instanceof z.ZodError) throw new ModelProviderError("response", `unexpected body at ${error.issues.slice(0, 3).map((i) => i.path.join(".") || "(root)").join(", ")}`);
    throw new ModelProviderError("connection");
  }
}
