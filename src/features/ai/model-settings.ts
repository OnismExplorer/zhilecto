import "server-only";
import { z } from "zod";
import { withAdmin } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { audit } from "@/features/admin/audit";
import { hasPermission, requireAdminActor } from "@/features/admin/actor";
import { notify } from "@/features/notifications/service";
import { decryptSecret as decryptKey, encryptSecret as encryptKey } from "@/lib/secret-box";
import { DEFAULT_BASE_URLS, MODEL_PROTOCOLS, type ModelProtocol } from "./protocol";

export type ModelConfig = { apiKey: string; model: string; baseURL?: string; provider: ModelProtocol; /** The site's shared model (rather than the account's own). */ shared?: boolean };
type StoredModel = { scope: string; model: string; baseUrl: string | null; encryptedKey: string; enabled: boolean; source: "personal" | "system"; provider: ModelProtocol };
export type ModelSummary = { model: string; baseUrl: string; hasKey: boolean; enabled: boolean; source: "personal" | "system"; provider: ModelProtocol };
export type AccessRequest = { userId: string; email: string; status: "pending" | "approved" | "rejected"; reason: string; reviewNote: string };

export function environmentConfig(): ModelConfig | null {
  const provider = z.enum(MODEL_PROTOCOLS).parse(process.env.AI_PROVIDER === "off" ? "anthropic" : process.env.AI_PROVIDER?.trim() || "anthropic");
  const apiKey = (process.env.AI_API_KEY || (provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY) || "").trim();
  if (!apiKey || process.env.AI_PROVIDER === "off") return null;
  const model = process.env.AI_MODEL?.trim() || (provider === "anthropic" ? "claude-opus-5-5" : "");
  if (!model) return null;
  return { apiKey, model, provider, baseURL: process.env.AI_BASE_URL?.trim() || undefined };
}

function summary(row: StoredModel | undefined): ModelSummary | null {
  return row ? { model: row.model, provider: row.provider, baseUrl: row.baseUrl || "", hasKey: !!row.encryptedKey, enabled: row.enabled, source: row.source } : null;
}
export async function modelSettingsView(userId: string) {
  return withAdmin(async (tx) => {
    const admin = await hasPermission(tx, userId, "ai.manage");
    const rows = await tx<StoredModel[]>`SELECT * FROM ai_model_settings WHERE scope IN (${userId},'system')`;
    const env = environmentConfig();
    const shared = summary(rows.find((r) => r.scope === "system")) ?? (env ? { model: env.model, provider: env.provider, baseUrl: admin ? env.baseURL || "" : "", hasKey: true, enabled: true, source: "system" as const } : null);
    // Users see only the shared model name and availability, never its endpoint or key.
    if (shared && !admin) shared.baseUrl = "";
    const requests = await tx<AccessRequest[]>`SELECT r.user_id,u.email,r.status,r.reason,r.review_note FROM ai_access_requests r JOIN users u ON u.id=r.user_id
      WHERE ${admin ? tx.raw("1=1") : tx`r.user_id=${userId}`} ORDER BY r.updated_at DESC`;
    // Approval is the right to use the shared model; whether it can be used right now is this.
    const sharedAvailable = !!shared && shared.enabled && shared.hasKey;
    return { admin, personal: summary(rows.find((r) => r.scope === userId)), shared, sharedAvailable, requests: [...requests] };
  });
}
export type ModelSettingsView = Awaited<ReturnType<typeof modelSettingsView>>;

/** Each invocation checks the account and approval again; never falls back around a denial. */
export async function resolveModelConfig(userId: string): Promise<ModelConfig | null> {
  return withAdmin(async (tx) => {
    if (!(await tx`SELECT id FROM users WHERE id=${userId} AND disabled_at IS NULL`).length) return null;
    const rows = await tx<StoredModel[]>`SELECT * FROM ai_model_settings WHERE scope IN (${userId},'system')`;
    const personal = rows.find((r) => r.scope === userId);
    if (personal?.source !== "system") {
      if (personal) return personal.enabled ? decode(personal) : null;
    }
    if (!await hasPermission(tx, userId, "ai.manage")) {
      if (!(await tx`SELECT user_id FROM ai_access_requests WHERE user_id=${userId} AND status='approved'`).length) return null;
    }
    const shared = rows.find((r) => r.scope === "system");
    const config = shared ? shared.enabled ? decode(shared) : null : environmentConfig();
    return config && { ...config, shared: true };
  });
}
function decode(row: StoredModel): ModelConfig {
  return { apiKey: decryptKey(row.encryptedKey), model: row.model, provider: row.provider, baseURL: row.baseUrl || undefined };
}
const modelInput = z.object({
  scope: z.enum(["personal", "system"]), model: z.string().trim().min(1).max(200),
  baseUrl: z.string().trim().max(500).default(""), apiKey: z.string().trim().max(2000).default(""), enabled: z.boolean(),
  provider: z.enum(MODEL_PROTOCOLS).default("anthropic"),
});
export async function saveModelSettings(userId: string, input: unknown) {
  const data = modelInput.parse(input);
  return withAdmin(async (tx) => {
    const admin = await hasPermission(tx, userId, "ai.manage");
    if (data.scope === "system") await requireAdminActor(tx, userId, "ai.manage");
    if (data.baseUrl) {
      let url: URL;
      try { url = new URL(data.baseUrl); } catch { throw new ActionFailure("VALIDATION", "模型服务地址无效。"); }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new ActionFailure("VALIDATION", "请使用不含凭据、查询参数或片段的 HTTP(S) 服务地址。");
      const allowed = [...Object.values(DEFAULT_BASE_URLS), ...(process.env.AI_ALLOWED_BASE_URLS || "").split(",").map((v) => v.trim().replace(/\/$/, "")).filter(Boolean)];
      if (!admin && !allowed.includes(data.baseUrl.replace(/\/$/, ""))) throw new ActionFailure("VALIDATION", "此模型服务地址尚未开放，请联系管理员加入 AI_ALLOWED_BASE_URLS。");
    }
    const scope = data.scope === "system" ? "system" : userId;
    const [old] = await tx<StoredModel[]>`SELECT * FROM ai_model_settings WHERE scope=${scope}`;
    const env = data.scope === "system" && !old ? environmentConfig() : null;
    const encrypted = data.apiKey ? encryptKey(data.apiKey) : old?.encryptedKey || (env && env.provider === data.provider && (env.baseURL || "") === data.baseUrl ? encryptKey(env.apiKey) : undefined);
    if (!encrypted) throw new ActionFailure("VALIDATION", "首次配置请填写 API 密钥。");
    if (!data.apiKey && old && (old.baseUrl !== (data.baseUrl || null) || old.provider !== data.provider)) throw new ActionFailure("VALIDATION", "更换接口协议或服务地址时请重新输入 API 密钥。");
    await tx`INSERT INTO ai_model_settings(scope,owner_id,model,base_url,encrypted_key,enabled,source,provider)
      VALUES(${scope},${data.scope === "system" ? null : userId},${data.model},${data.baseUrl || null},${encrypted},${data.enabled},${data.scope},${data.provider})
      ON CONFLICT(scope) DO UPDATE SET model=EXCLUDED.model,base_url=EXCLUDED.base_url,encrypted_key=EXCLUDED.encrypted_key,enabled=EXCLUDED.enabled,source=EXCLUDED.source,provider=EXCLUDED.provider`;
  });
}
export async function selectModelSource(userId: string, source: "personal" | "system") {
  await withAdmin(async (tx) => {
    if (source === "system") {
      if (!await hasPermission(tx, userId, "ai.manage") && !(await tx`SELECT user_id FROM ai_access_requests WHERE user_id=${userId} AND status='approved'`).length) throw new ActionFailure("VALIDATION", "请先申请共享模型，审批通过后再切换。");
      await tx`INSERT INTO ai_model_settings(scope,owner_id,model,encrypted_key,source) VALUES(${userId},${userId},'', '', 'system')
        ON CONFLICT(scope) DO UPDATE SET source='system'`;
    } else {
      const [row] = await tx<StoredModel[]>`SELECT * FROM ai_model_settings WHERE scope=${userId}`;
      if (!row?.encryptedKey) throw new ActionFailure("VALIDATION", "请先保存自己的模型配置。");
      await tx`UPDATE ai_model_settings SET source='personal' WHERE scope=${userId}`;
    }
  });
}
export async function requestSharedModel(userId: string, reason: string) {
  const text = z.string().trim().min(5, "请填写至少 5 个字的申请用途").max(1000).parse(reason);
  await withAdmin(async (tx) => {
    const request = tx`INSERT INTO ai_access_requests(user_id,status,reason,updated_at) VALUES(${userId},'pending',${text},${tx.now})`;
    if (tx.dialect === "mysql") {
      await tx`${request}
        ON DUPLICATE KEY UPDATE reason=IF(status='rejected',VALUES(reason),reason),
          review_note=IF(status='rejected','',review_note), reviewed_by=IF(status='rejected',NULL,reviewed_by),
          updated_at=IF(status='rejected',VALUES(updated_at),updated_at), status=IF(status='rejected','pending',status)`;
      return;
    }
    await tx`${request}
      ON CONFLICT(user_id) DO UPDATE SET status='pending',reason=EXCLUDED.reason,review_note='',reviewed_by=NULL,updated_at=EXCLUDED.updated_at
      WHERE ai_access_requests.status='rejected'`;
  });
}
export async function reviewSharedModel(adminId: string, userId: string, status: "approved" | "rejected", note: string) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "ai.manage");
    const result = await tx`UPDATE ai_access_requests SET status=${status},review_note=${note},reviewed_by=${adminId},updated_at=${tx.now} WHERE user_id=${userId}`;
    if (!result.count) throw new ActionFailure("NOT_FOUND", "申请不存在。");
    const [u] = await tx<{ email: string }[]>`SELECT email FROM users WHERE id=${userId}`;
    await audit(tx, actor, "ai.review", { id: userId, label: u?.email ?? "" }, { status });
    await notify(tx, userId, {
      kind: "ai_access",
      title: status === "approved" ? "共享 AI 模型申请已通过" : "共享 AI 模型申请未通过",
      body: note || (status === "approved" ? "现在可以在 AI 助手中使用站点提供的模型了。" : "可以修改用途说明后重新申请。"),
      href: "/manage/ai/models",
    });
  });
}

