import { expect, test } from "@playwright/test";
import { createAccount, go, login, noHorizontalOverflow, ready, reload, selectValue } from "./fixtures";

for (const provider of ["openai", "openai-compatible", "openai-responses", "gemini"]) {
  test(`AI protocols: ${provider} config survives reload and creates validated drafts`, async ({ page }) => {
    await login(page, await createAccount(`protocol-${provider}`));
    await go(page, "/manage/ai/models");
    await ready(page);
    const own = page.locator('section[aria-labelledby="personal-model-heading"]');
    await selectValue(own.getByLabel("接口协议"), provider);
    await own.getByLabel("模型名称").fill("fixed-e2e-model");
    await own.getByLabel("服务地址").fill(provider === "gemini" ? "http://localhost:3199/gemini/v1beta" : "http://localhost:3199/openai/v1");
    await own.getByLabel("API 密钥").fill("protocol-test-key");
    await own.getByRole("button", { name: "保存个人模型" }).click();
    await expect(page.getByText("个人模型已保存并选用。")).toBeVisible();
    await expect(own.getByLabel("API 密钥")).toHaveValue("");
    await reload(page);
    await ready(page);
    await expect(own.getByLabel("接口协议")).toHaveAttribute("data-value", provider);
    await go(page, "/manage/ai");
    await ready(page);
    await page.getByLabel("材料", { exact: true }).fill("面试时问了 HTTP 缓存：强缓存和协商缓存的区别，以及 TCP 为什么需要三次握手。");
    await page.getByRole("button", { name: "生成题目草稿" }).click();
    await expect(page.getByText("拆题已生成 2 条")).toBeVisible();
    await expect(page.getByLabel("题干").first()).toHaveValue("HTTP 强缓存与协商缓存分别由哪些响应头控制？");
    await page.setViewportSize({ width: 320, height: 900 });
    await noHorizontalOverflow(page);
  });
}
