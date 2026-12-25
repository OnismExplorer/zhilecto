import { z } from "zod";
import type { CodingStyle } from "@/lib/coding-task";
import { CodingFailure, type ModelProfile } from "./schemas";
import { withAdmin } from "@/lib/db/core";
import { limitsOf, type AiCaller } from "@/features/ai/usage";
import { resolveModelConfig, type ModelConfig } from "@/features/ai/model-settings";
import { requestModel } from "@/features/ai/provider";

export function configuredModelProfile(config: ModelConfig): ModelProfile {
  return { model: config.model, baseURL: config.baseURL || null, provider: config.provider, maxTokens: 8192, sampling: "provider-default", protocol: "prompt-only-v1" };
}

/**
 * The model a prompt evaluation will use for this account: the same resolution as the AI
 * assistant (own model, else the approved shared one), so the page shows what the submission and
 * the worker actually get. Null when there is none; source-code mode needs no model.
 */
export async function resolveCodingProfile(userId: string): Promise<ModelProfile | null> {
  const config = await resolveModelConfig(userId);
  return config ? configuredModelProfile(config) : null;
}

/** What a new evaluation needs of the account: its model, and the limits its calls count toward. */
export async function resolveCodingAccess(userId: string): Promise<{ profile: ModelProfile | null; caller: AiCaller }> {
  const config = await resolveModelConfig(userId);
  const limits = await withAdmin((tx) => limitsOf(tx, userId));
  return { profile: config ? configuredModelProfile(config) : null, caller: { limits, shared: !!config?.shared } };
}

export function modelProfile(): ModelProfile {
  const model = process.env.AI_CODING_MODEL?.trim();
  if (!model || !(process.env.AI_CODING_API_KEY || process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY)) throw new CodingFailure(503, "提示词评测需要配置 AI_CODING_MODEL 和 AI_CODING_API_KEY");
  return { model, baseURL: process.env.AI_CODING_BASE_URL || null, maxTokens: 8192, sampling: "provider-default", protocol: "prompt-only-v1" };
}

/** `problem`: why there is no code (the model's answer counts as a failed trial). */
export type Generation = { code: string | null; problem?: string; inputTokens: number; outputTokens: number };

/**
 * Whether the answer came from the model asked for. Services name a model by its alias's current
 * snapshot (gpt-x → gpt-x-2026-01-31) or without a gateway's vendor prefix; a request that names
 * a snapshot must get exactly that one.
 */
export function sameModel(requested: string, answered: string): boolean {
  const name = (s: string) => s.trim().toLowerCase().replace(/^.*\//, "");
  const asked = name(requested), got = name(answered);
  if (asked === got) return true;
  const stem = asked.replace(/-latest$/, "");
  return got.startsWith(`${stem}-`) && /^-(?:v?\d{3,4}|\d{6}|\d{8}|\d{4}-\d{2}-\d{2}|(?:preview-)?\d{2}-\d{2,4})$/.test(got.slice(stem.length)) && !/-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2})$/.test(stem);
}

/** The code in a model's answer: the JSON object asked for, also when it arrives in a Markdown fence. */
export function producedCode(text: string): string | null {
  const json = text.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i, "$1");
  try {
    return z.object({ code: z.string().trim().min(1).max(100000) }).parse(JSON.parse(json)).code;
  } catch {
    return null;
  }
}

/** What the model is told about the form of its answer (never about the task: that is the prompt being evaluated). */
function deliveryRules(language: string, style: CodingStyle): string {
  // Java and C++ have no functions outside a class for the harness to call by name.
  const where = language === "java" || language === "cpp" ? " as public methods of class Solution" : "";
  const form = style === "function"
    ? `Write only ${language} code that defines the function(s) or class(es) the request describes${where}. Keep the names and types of the starter code when there is one. A test harness calls them by name and checks the returned value: do not read standard input, do not print the result and do not call them yourself.`
    : `Write a complete single-file ${language} program using standard input/output. Java must use public class Main.`;
  return `${form} Use only the standard library. Return exactly one JSON object {"code":"source code"}, without Markdown fences. No tools or network are available.`;
}

export async function generateCode(profile: ModelProfile, prompt: string, language: string, starter: string, signal: AbortSignal, config?: ModelConfig, style: CodingStyle = "stdio"): Promise<Generation> {
  const current = config ? configuredModelProfile(config) : modelProfile();
  if (current.model !== profile.model || current.baseURL !== profile.baseURL || (current.provider ?? "anthropic") !== (profile.provider ?? "anthropic") || current.maxTokens !== profile.maxTokens || current.sampling !== profile.sampling || current.protocol !== profile.protocol) throw new CodingFailure(503, "模型配置已变更，请重新提交评测");
  // No hidden task statement, reference solution, answer keys, tests or model fallback.
  let response;
  try {
    response = await requestModel(config ?? { apiKey: process.env.AI_CODING_API_KEY || process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || "", model: profile.model, provider: "anthropic", baseURL: profile.baseURL || undefined }, {
      maxTokens: profile.maxTokens, timeoutMs: 90_000, signal,
      system: deliveryRules(language, style),
      user: JSON.stringify({ prompt, ...(starter ? { starter } : {}) }),
    });
  } catch { throw new CodingFailure(503, "模型服务无法响应，未将本次服务故障计成答错；如需重试请新建评测"); }
  if (!sameModel(profile.model, response.model)) throw new CodingFailure(503, `模型服务实际返回的模型（${response.model.slice(0, 80)}）与固定配置（${profile.model}）不一致`);
  // An answer without usable code is a valid failed trial.
  const code = response.stop === "complete" ? producedCode(response.text) : null;
  const problem = code ? undefined
    : response.stop === "truncated" ? `模型的输出达到 ${profile.maxTokens} token 上限，没有写完`
    : response.stop === "refusal" ? "模型拒绝了这个请求"
    : "模型没有按约定的 JSON 格式返回源码";
  return { code, ...(problem ? { problem } : {}), inputTokens: response.inputTokens, outputTokens: response.outputTokens };
}
