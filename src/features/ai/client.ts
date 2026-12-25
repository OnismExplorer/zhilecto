import "server-only";
import { z } from "zod";
import { withAdmin, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { resolveModelConfig, type ModelConfig } from "./model-settings";
import { finishAiUsage, limitsOf, reserveAiUsage, type AiCaller, type AiFeature } from "./usage";
import { ModelProviderError, requestModel, type ModelImage, type ModelReply } from "./provider";

/**
 * Resolves the caller's personal model or approved shared model from settings.
 * AI_API_KEY / AI_MODEL / AI_BASE_URL remain the shared fallback for older installs.
 * Content is sent to the model only when the user starts a task, and every result lands in
 * the drafts inbox for review; nothing is written to the library without confirmation.
 */
export const DEFAULT_MODEL = "claude-opus-5-5";

export async function aiConfig(userId: string) {
  return resolveModelConfig(userId);
}

export const aiEnabled = async (userId: string) => {
  try { return (await aiConfig(userId)) !== null; }
  catch (error) {
    // A pending optional-AI migration must not break a saved question's detail page.
    const e = error as { code?: string; message?: string };
    if ((e.code === "ERR_SQLITE_ERROR" || e.code === "42P01") && /(?:no such table: |relation ")ai_model_settings/.test(e.message ?? "")) {
      console.error("AI settings schema is missing. Run npm run db:migrate and restart the server.");
      return false;
    }
    throw error;
  }
};

/** A caller's model and limits, checked anew for every request (approval may have been withdrawn). */
export type AiAccess = AiCaller & { userId: string; config: ModelConfig };

export async function requireAi(userId: string, refusal = "请先配置自己的模型，或申请共享模型并等待审批。"): Promise<AiAccess> {
  // aiEnabled first: it also copes with a database that has not been migrated yet.
  const config = (await aiEnabled(userId)) ? await aiConfig(userId) : null;
  if (!config) throw new ActionFailure("VALIDATION", refusal);
  return { userId, config, shared: !!config.shared, limits: await withAdmin((tx) => limitsOf(tx, userId)) };
}

/** A call counted toward the limits but not made yet: pass it to generate(). */
export type AiCall = { access: AiAccess; usageId: string };

/** Counts one call, in the caller's transaction (a refused or failed lookup is not counted). */
export async function reserveCall(tx: Tx, access: AiAccess, feature: AiFeature): Promise<AiCall> {
  const [usageId] = await reserveAiUsage(tx, feature, access);
  return { access, usageId };
}

/**
 * One structured-output request for a call reserved with reserveCall; the response is validated
 * against `schema` before use, and the reservation is completed with what the call took.
 */
export async function generate<S extends z.ZodType>({ access, usageId }: AiCall, system: string, user: string, schema: S, images?: ModelImage[]): Promise<{ data: z.infer<S>; model: string }> {
  let reply: ModelReply | undefined;
  let ok = false;
  try {
    const result = await generateStructured(access.config, system, user, schema, (r) => (reply = r), images);
    ok = true;
    return result;
  } finally {
    await finishAiUsage(access.userId, { id: usageId }, { ok, model: reply?.model || access.config.model, inputTokens: reply?.inputTokens, outputTokens: reply?.outputTokens });
  }
}

export async function generateStructured<S extends z.ZodType>(cfg: ModelConfig, system: string, user: string, schema: S, onReply?: (reply: ModelReply) => void, images?: ModelImage[]): Promise<{ data: z.infer<S>; model: string }> {
  let res: ModelReply | undefined;
  try {
    res = await requestModel(cfg, {
      system: `${system}\n只返回符合以下 JSON Schema 的 JSON 对象，不要添加 Markdown 围栏或解释：\n${JSON.stringify(z.toJSONSchema(schema))}`,
      user, images, maxTokens: 16000,
    });
    onReply?.(res);
    if (res.stop === "refusal") throw new ActionFailure("VALIDATION", "AI 没有处理这段内容。可以调整后再试。");
    if (res.stop === "truncated") throw new ActionFailure("VALIDATION", "内容过长，AI 没能完整生成。请拆成几段分别处理。");
    const json = res.text.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i, "$1");
    return { data: schema.parse(JSON.parse(json)), model: res.model || cfg.model };
  } catch (err) {
    if (err instanceof ActionFailure) throw err;
    if (err instanceof ModelProviderError) {
      if (err.kind === "auth") throw new ActionFailure("ERROR", "AI 服务的密钥无效或没有访问权限，请检查模型配置。");
      if (err.kind === "rate_limit") throw new ActionFailure("ERROR", "AI 服务繁忙，请稍后重试。");
      if (err.kind === "request" && images?.length) throw new ActionFailure("VALIDATION", "AI 服务拒绝了这次请求：当前模型可能不能识别图片。请在「AI 助手 → 模型设置」里换成支持图片的模型。");
      if (err.kind === "request") throw new ActionFailure("VALIDATION", "AI 服务拒绝了这次请求，请检查模型名称、接口协议或材料长度。");
      if (err.kind === "connection") throw new ActionFailure("ERROR", "无法连接 AI 服务，请检查配置或稍后重试。");
    }
    console.warn("AI output rejected", outputDiagnosis(err, cfg, res?.text));
    throw new ActionFailure("ERROR", "AI 返回的内容格式不正确，请重试。");
  }
}

/**
 * Why a structured reply was turned down, for the server log: the stage that failed, the shape of
 * the text and which fields broke the schema. Never the text, the prompt, the key or the address.
 */
export function outputDiagnosis(err: unknown, cfg: Pick<ModelConfig, "provider" | "model">, text?: string) {
  const trimmed = text?.trim() ?? "";
  return {
    provider: cfg.provider,
    model: cfg.model,
    stage: err instanceof ModelProviderError ? `provider ${err.kind}${err.detail ? ` (${err.detail})` : ""}` : err instanceof SyntaxError ? "json" : err instanceof z.ZodError ? "schema" : "other",
    chars: text === undefined ? null : text.length,
    shape: text === undefined ? null : !trimmed ? "empty" : trimmed.startsWith("```") ? "fenced" : trimmed.startsWith("{") ? (trimmed.endsWith("}") ? "object" : "object, unterminated") : "prose first",
    issues: err instanceof z.ZodError ? err.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`) : undefined,
  };
}
