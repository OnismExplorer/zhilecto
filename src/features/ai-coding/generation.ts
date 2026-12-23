import { z } from "zod";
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

export type Generation = { code: string | null; inputTokens: number; outputTokens: number };
export async function generateCode(profile: ModelProfile, prompt: string, language: string, starter: string, signal: AbortSignal, config?: ModelConfig): Promise<Generation> {
  const current = config ? configuredModelProfile(config) : modelProfile();
  if (current.model !== profile.model || current.baseURL !== profile.baseURL || (current.provider ?? "anthropic") !== (profile.provider ?? "anthropic") || current.maxTokens !== profile.maxTokens || current.sampling !== profile.sampling || current.protocol !== profile.protocol) throw new CodingFailure(503, "模型配置已变更，请重新提交评测");
  // No hidden task statement, reference solution, answer keys, tests or model fallback.
  let response;
  try {
    response = await requestModel(config ?? { apiKey: process.env.AI_CODING_API_KEY || process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || "", model: profile.model, provider: "anthropic", baseURL: profile.baseURL || undefined }, {
      maxTokens: profile.maxTokens, timeoutMs: 90_000, signal,
      system: `Write a complete single-file ${language} program using standard input/output. Java must use public class Main. Use only the standard library. Return exactly one JSON object {"code":"source code"}, without Markdown fences. No tools or network are available.`,
      user: JSON.stringify({ prompt, ...(starter ? { starter } : {}) }),
    });
  } catch { throw new CodingFailure(503, "模型服务无法响应，未将本次服务故障计成答错；如需重试请新建评测"); }
  if (response.model.replace(/^models\//, "") !== profile.model.replace(/^models\//, "")) throw new CodingFailure(503, "模型服务实际返回的模型与固定配置不一致");
  let code: string | null = null;
  if (response.stop === "complete") {
    try { code = z.object({ code: z.string().trim().min(1).max(100000) }).strict().parse(JSON.parse(response.text)).code; } catch { /* invalid artifacts are valid failed trials */ }
  }
  return { code, inputTokens: response.inputTokens, outputTokens: response.outputTokens };
}
