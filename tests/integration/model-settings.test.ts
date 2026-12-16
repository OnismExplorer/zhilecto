import { afterEach, describe, expect, it, vi } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { modelSettingsView, requestSharedModel, resolveModelConfig, reviewSharedModel, saveModelSettings, selectModelSource } from "@/features/ai/model-settings";
import { deploymentMode, saveDeploymentMode } from "@/features/system/service";
import { resolveGithubIdentity } from "@/features/auth/github-service";
import { createUser, setupCleanDatabase } from "./helpers";
import { MODEL_PROTOCOLS } from "@/features/ai/protocol";

setupCleanDatabase();
afterEach(() => vi.unstubAllEnvs());
const shared = { scope: "system", model: "shared-model", apiKey: "secret-shared", baseUrl: "", enabled: true };
async function accounts() {
  vi.stubEnv("AI_CONFIG_SECRET", "integration-encryption-secret");
  vi.stubEnv("AI_API_KEY", "env-key");
  vi.stubEnv("AI_PROVIDER", "anthropic");
  const admin = await createUser("admin");
  const user = await createUser("ordinary");
  await withAdmin((tx) => tx`INSERT INTO system_administrators(user_id) VALUES(${admin})`);
  return { admin, user };
}

describe("model settings and deployment permissions", () => {
  it.each(MODEL_PROTOCOLS)("persists %s for personal and approved shared models", async (provider) => {
    const { admin, user } = await accounts();
    await saveModelSettings(admin, { ...shared, provider });
    expect((await modelSettingsView(user)).shared?.provider).toBe(provider);
    expect(await resolveModelConfig(user)).toBeNull();
    await requestSharedModel(user, "使用不同协议的共享模型");
    await reviewSharedModel(admin, user, "approved", "");
    expect(await resolveModelConfig(user)).toMatchObject({ provider, apiKey: "secret-shared" });
    await saveModelSettings(user, { ...shared, scope: "personal", provider, model: "personal-model", apiKey: "personal-key" });
    expect(await resolveModelConfig(user)).toMatchObject({ provider, model: "personal-model", apiKey: "personal-key" });
    expect((await modelSettingsView(user)).personal?.provider).toBe(provider);
  });

  it("requires a new credential when changing protocol and rejects unsupported protocols", async () => {
    const { user } = await accounts();
    await saveModelSettings(user, { ...shared, scope: "personal" });
    await expect(saveModelSettings(user, { ...shared, scope: "personal", provider: "openai", apiKey: "" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await resolveModelConfig(user))?.provider).toBe("anthropic");
    await expect(saveModelSettings(user, { ...shared, scope: "personal", provider: "unsupported" })).rejects.toBeDefined();
    await saveModelSettings(user, { ...shared, scope: "personal", provider: "openai", apiKey: "new-key" });
    expect(await resolveModelConfig(user)).toMatchObject({ provider: "openai", apiKey: "new-key" });
  });

  it("requires approval in both deployment modes, blocks direct selection and permits immediate revocation", async () => {
    const { admin, user } = await accounts();
    await saveModelSettings(admin, shared);
    for (const mode of ["private", "public"] as const) {
      await saveDeploymentMode(admin, mode);
      expect(await resolveModelConfig(user)).toBeNull();
      await expect(selectModelSource(user, "system")).rejects.toMatchObject({ code: "VALIDATION" });
    }
    await requestSharedModel(user, "学习复习与整理题库");
    await requestSharedModel(user, "重复请求不会改变审批状态");
    expect((await modelSettingsView(user)).requests).toHaveLength(1);
    await reviewSharedModel(admin, user, "approved", "同意");
    expect(await resolveModelConfig(user)).toMatchObject({ apiKey: "secret-shared", model: "shared-model" });
    await requestSharedModel(user, "再次申请不能覆盖已通过状态");
    expect((await modelSettingsView(user)).requests[0].status).toBe("approved");
    await selectModelSource(user, "system");
    await reviewSharedModel(admin, user, "rejected", "已撤销");
    expect(await resolveModelConfig(user)).toBeNull();
    await requestSharedModel(user, "重新申请整理材料");
    expect((await modelSettingsView(user)).requests[0]).toMatchObject({ status: "pending", reviewNote: "" });
  });

  it("isolates personal keys, preserves blank keys, supports switching and encrypts storage", async () => {
    const { admin, user } = await accounts();
    const other = await createUser("other");
    await saveModelSettings(admin, shared);
    await saveModelSettings(user, { ...shared, scope: "personal", model: "my-model", apiKey: "secret-personal" });
    expect(await resolveModelConfig(user)).toMatchObject({ apiKey: "secret-personal", model: "my-model" });
    expect(await resolveModelConfig(other)).toBeNull();
    await saveModelSettings(user, { ...shared, scope: "personal", model: "my-model-2", apiKey: "" });
    expect(await resolveModelConfig(user)).toMatchObject({ apiKey: "secret-personal", model: "my-model-2" });
    const [stored] = await withAdmin((tx) => tx<{ encryptedKey: string }[]>`SELECT encrypted_key FROM ai_model_settings WHERE scope=${user}`);
    expect(stored.encryptedKey).not.toContain("secret-personal");
    expect(JSON.stringify(await modelSettingsView(user))).not.toMatch(/secret-personal|secret-shared|encryptedKey/);
    await requestSharedModel(user, "希望使用管理员模型");
    await reviewSharedModel(admin, user, "approved", "");
    await selectModelSource(user, "system");
    expect((await resolveModelConfig(user))?.model).toBe("shared-model");
    await selectModelSource(user, "personal");
    expect((await resolveModelConfig(user))?.model).toBe("my-model-2");
    await saveModelSettings(user, { ...shared, scope: "personal", apiKey: "", enabled: false });
    expect(await resolveModelConfig(user)).toBeNull(); // explicit disable cannot consume shared quota
  });

  it("rejects ordinary-user system writes, reviews and arbitrary server endpoints", async () => {
    const { admin, user } = await accounts();
    await expect(saveModelSettings(user, shared)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(saveDeploymentMode(user, "public")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(reviewSharedModel(user, user, "approved", "self approve")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(withUser(user, (tx) => tx`UPDATE system_settings SET deployment_mode='public' WHERE id=1`)).rejects.toBeDefined();
    await expect(withUser(user, (tx) => tx`INSERT INTO system_administrators(user_id) VALUES(${user})`)).rejects.toBeDefined();
    await expect(saveModelSettings(user, { ...shared, scope: "personal", baseUrl: "http://127.0.0.1:9000" })).rejects.toMatchObject({ code: "VALIDATION" });
    await saveModelSettings(admin, shared);
    await saveModelSettings(admin, { ...shared, enabled: false, apiKey: "" });
    expect(await resolveModelConfig(admin)).toBeNull(); // disabled DB config never falls back to env
    expect(await deploymentMode()).toBe("private");
  });

  it("uses environment settings only as the approved shared fallback", async () => {
    const { admin, user } = await accounts();
    expect((await resolveModelConfig(admin))?.apiKey).toBe("env-key");
    expect(await resolveModelConfig(user)).toBeNull();
    await requestSharedModel(user, "需要使用环境变量配置模型");
    await reviewSharedModel(admin, user, "approved", "");
    expect((await resolveModelConfig(user))?.apiKey).toBe("env-key");
    await withAdmin((tx) => tx`UPDATE users SET disabled_at=${tx.now} WHERE id=${user}`);
    expect(await resolveModelConfig(user)).toBeNull();
  });

  it("closes public registration in private mode and preserves existing GitHub sign-in", async () => {
    const { admin } = await accounts();
    const cfg = { clientId: "x", clientSecret: "x", signup: "open" as const, allowed: new Set<string>(), oauthUrl: "", apiUrl: "" };
    const profile = { id: "123456", login: "model-tests", name: "test", avatarUrl: null, email: "model-tests@example.com" };
    expect(await resolveGithubIdentity(cfg, profile, "login", null)).toEqual({ ok: false, error: "signup_closed" });
    await saveDeploymentMode(admin, "public");
    expect(await resolveGithubIdentity(cfg, profile, "login", null)).toMatchObject({ ok: true, created: true });
    await saveDeploymentMode(admin, "private");
    expect(await resolveGithubIdentity(cfg, profile, "login", null)).toMatchObject({ ok: true, created: false });
    expect(await resolveGithubIdentity(cfg, { ...profile, id: "different" }, "login", null)).toMatchObject({ ok: false, error: "signup_closed" });
  });
});
