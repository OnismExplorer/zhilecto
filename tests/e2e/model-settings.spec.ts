import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, reload } from "./fixtures";

test("model settings: personal model, shared approval and revocation; system settings stay with administrators", async ({ page, browser }) => {
  const adminEmail = await createAccount("model-admin", { admin: true });
  const userEmail = await createAccount("model-user");
  await login(page, userEmail);
  await go(page, "/manage/ai/models");
  await expect(page.getByRole("heading", { name: "我的模型" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "部署模式" })).toHaveCount(0);
  // 系统管理 is for administrators only.
  await go(page, "/admin/settings");
  await expect(page.getByText("找不到这个页面")).toBeVisible();
  await go(page, "/manage/ai/models");
  const own = page.locator('section[aria-labelledby="personal-model-heading"]');
  await own.getByLabel("模型名称").fill("personal-test-model");
  await own.getByLabel("API 密钥").fill("personal-e2e-secret");
  await own.getByRole("button", { name: "保存个人模型" }).click();
  await expect(page.getByText("个人模型已保存并选用。")).toBeVisible();
  await expect(own.getByLabel("API 密钥")).toHaveValue("");
  await page.getByLabel("申请用途").fill("用于复习资料整理与面试准备");
  await page.getByRole("button", { name: "提交使用申请" }).click();
  await expect(page.getByText("申请状态：待审批")).toBeVisible();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  try {
    // No shared model yet: approval only grants the right; nothing claims a working shared model.
    // The e2e server has an environment model (the mock service), so the administrator switching
    // the shared model off stands for "not enabled"; the form keeps the mock address.
    await login(admin, adminEmail);
    await go(admin, "/admin/ai");
    const shared = admin.locator('section[aria-labelledby="shared-config-heading"]');
    const sharedOn = shared.getByRole("switch", { name: "启用共享模型" });
    await expect(sharedOn).toBeChecked();
    // Still the mock service: a blank address would mean the real provider with a test key.
    await expect(shared.getByLabel("服务地址")).toHaveValue(/^http:\/\/localhost:\d+\/anthropic$/);
    await sharedOn.click();
    await expect(sharedOn).not.toBeChecked();
    await shared.getByRole("button", { name: "保存共享模型" }).click();
    await expect(shared.getByText("共享模型已保存。")).toBeVisible();
    await reload(page);
    await expect(page.getByText("共享服务：管理员尚未启用")).toBeVisible();

    await reload(admin);
    const request = admin.locator("li").filter({ hasText: userEmail });
    await expect(request.getByText(/批准后对方只获得使用资格：共享模型尚未配置或启用/)).toBeVisible();
    await request.getByLabel("审批意见（可选）").fill("学习用途通过");
    await request.getByRole("button", { name: "批准", exact: true }).click();
    await expect(request.getByText("已批准使用资格。共享模型启用后，对方即可使用。")).toBeVisible();
    await reload(page);
    await expect(page.getByText("申请状态：已通过（已获得使用资格） · 学习用途通过")).toBeVisible();
    await expect(page.getByText("资格已通过，等待管理员启用共享模型")).toBeVisible();
    await expect(page.getByText("当前来源：管理员共享模型")).toHaveCount(0);
    await expect(page.getByText("当前来源：个人模型")).toBeVisible();
    await expect(page.getByRole("button", { name: "使用共享模型", exact: true })).toHaveCount(0);

    // Enabled afterwards: usable without applying again.
    await reload(admin);
    await shared.getByLabel("模型名称").fill("shared-e2e-model");
    await shared.getByLabel("API 密钥").fill("shared-e2e-secret");
    await sharedOn.click();
    await expect(sharedOn).toBeChecked();
    await shared.getByRole("button", { name: "保存共享模型" }).click();
    await expect(shared.getByText("共享模型已保存。")).toBeVisible();
    await expect(shared.getByLabel("API 密钥")).toHaveValue("");
    await expect(request.getByText(/共享模型尚未配置或启用/)).toHaveCount(0);
    await reload(page);
    await expect(page.getByText("共享服务：可用 · shared-e2e-model", { exact: false })).toBeVisible();
    await expect(page.getByText("资格已通过，等待管理员启用共享模型")).toHaveCount(0);
    await page.getByRole("button", { name: "使用共享模型", exact: true }).click();
    await expect(page.getByText("已切换到共享模型。")).toBeVisible();
    await expect(page.getByText("当前来源：管理员共享模型")).toBeVisible();
    await request.getByRole("button", { name: "撤销权限" }).click();
    await expect(request.getByText("共享模型权限已拒绝或撤销。")).toBeVisible();
    await reload(page);
    await expect(page.getByText("申请状态：未通过 / 已撤销", { exact: false })).toBeVisible();
    await go(page, "/manage/ai");
    await expect(page.getByText("AI 助手未启用", { exact: true })).toBeVisible();
    await go(page, "/manage/ai/models");
    await page.getByRole("button", { name: "使用个人模型", exact: true }).click();
    await expect(page.getByText("已切换到个人模型。")).toBeVisible();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await noHorizontalOverflow(page);
      await admin.setViewportSize({ width, height: 900 });
      await noHorizontalOverflow(admin);
    }
  } finally {
    await adminContext.close();
    // The shared model is site-wide: put back the environment model every later AI test relies on.
    await withAdmin((tx) => tx`DELETE FROM ai_model_settings WHERE scope = 'system'`);
  }
});

test("public system: anyone can register from the login page; a private deployment shows no sign-up", async ({ page, browser }) => {
  // Start from a private deployment whatever an earlier test left behind.
  await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='private' WHERE id=1`);
  const adminEmail = await createAccount("deploy-admin", { admin: true });
  await login(page, adminEmail);
  await go(page, "/admin/settings");
  await ready(page); // choose only after hydration
  const modes = page.getByRole("radiogroup", { name: "部署模式" });
  await modes.getByRole("radio", { name: /公用系统/ }).click();
  await page.getByRole("button", { name: "保存部署模式" }).click();
  await expect(page.getByText(/已切换为公用系统/)).toBeVisible();

  // Another browser, signed out: the login page offers sign-up.
  const visitor = await browser.newContext();
  try {
    const v = await visitor.newPage();
    await go(v, "/login");
    await expect(v.getByText("私人使用模式")).toHaveCount(0);
    await v.getByRole("link", { name: "注册", exact: true }).click();
    await expect(v.getByRole("heading", { name: "创建账号" })).toBeVisible();
    const email = `signup-${Date.now()}@zhilecto.test`;
    await v.locator("#name").fill("新同学");
    await v.locator("#email").fill(email);
    await v.locator("#password").fill("short");
    await v.locator("#confirm").fill("short");
    await v.getByRole("button", { name: "注册并验证邮箱" }).click();
    await expect(v.getByText("密码至少 8 位")).toBeVisible();
    await v.locator("#password").fill("signup-pass-123");
    await v.locator("#confirm").fill("signup-pass-123");
    await v.getByRole("button", { name: "注册并验证邮箱" }).click();
    // The site sends mail (the e2e server points at the mock SMTP server): confirm, then signed in.
    await expect(v.getByText("验证邮件已发送")).toBeVisible();
    let link = "";
    await expect
      .poll(async () => {
        const res = await fetch(`http://localhost:3199/__mail?to=${encodeURIComponent(email)}`);
        link = res.ok ? (/(http:\/\/\S+?token=[\w-]{43})/.exec((await res.json()).text)?.[1] ?? "") : "";
        return link;
      })
      .toContain("/register/verify?token=");
    await go(v, link);
    await v.getByRole("button", { name: "完成注册并登录" }).click();
    await expect(v).toHaveURL(/\/today/);
    // The same email cannot register twice.
    await v.context().clearCookies();
    await go(v, "/register");
    await v.locator("#email").fill(email);
    await v.locator("#password").fill("signup-pass-123");
    await v.locator("#confirm").fill("signup-pass-123");
    await v.getByRole("button", { name: "注册并验证邮箱" }).click();
    await expect(v.getByText("这个邮箱已经注册过了，请直接登录。")).toBeVisible();

    // Back to a private deployment: no sign-up anywhere.
    await modes.getByRole("radio", { name: /私人部署/ }).click();
    await page.getByRole("button", { name: "保存部署模式" }).click();
    await expect(page.getByText(/已切换为私人部署/)).toBeVisible();
    await go(v, "/login");
    await expect(v.getByRole("link", { name: "注册", exact: true })).toHaveCount(0);
    await expect(v.getByText(/此站点为私人部署，不开放注册/)).toBeVisible();
    await go(v, "/register");
    await expect(v.getByRole("heading", { name: "暂不开放注册" })).toBeVisible();
  } finally {
    await visitor.close();
  }
});
