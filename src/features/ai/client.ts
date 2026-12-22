import "server-only";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { resolveModelConfig, type ModelConfig } from "./model-settings";
import { ModelProviderError, requestModel, type ModelReply } from "./provider";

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

/** One structured-output request; the response is validated against `schema` before use. */
export async function generate<S extends z.ZodType>(system: string, user: string, schema: S, userId: string): Promise<{ data: z.infer<S>; model: string }> {
  const cfg = await aiConfig(userId);
  if (!cfg) throw new ActionFailure("VALIDATION", "请在管理 → AI 助手中配置自己的模型，或申请使用管理员的共享模型。");
  return generateStructured(cfg, system, user, schema);
}

export async function generateStructured<S extends z.ZodType>(cfg: ModelConfig, system: string, user: string, schema: S): Promise<{ data: z.infer<S>; model: string }> {
  let res: ModelReply | undefined;
  try {
    res = await requestModel(cfg, {
      system: `${system}\n只返回符合以下 JSON Schema 的 JSON 对象，不要添加 Markdown 围栏或解释：\n${JSON.stringify(z.toJSONSchema(schema))}`,
      user, maxTokens: 16000,
    });
    if (res.stop === "refusal") throw new ActionFailure("VALIDATION", "AI 没有处理这段内容。可以调整后再试。");
    if (res.stop === "truncated") throw new ActionFailure("VALIDATION", "内容过长，AI 没能完整生成。请拆成几段分别处理。");
    const json = res.text.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i, "$1");
    return { data: schema.parse(JSON.parse(json)), model: res.model || cfg.model };
  } catch (err) {
    if (err instanceof ActionFailure) throw err;
    if (err instanceof ModelProviderError) {
      if (err.kind === "auth") throw new ActionFailure("ERROR", "AI 服务的密钥无效或没有访问权限，请检查模型配置。");
      if (err.kind === "rate_limit") throw new ActionFailure("ERROR", "AI 服务繁忙，请稍后重试。");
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
