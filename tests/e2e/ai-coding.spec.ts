import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, fillControlled, go, login, noHorizontalOverflow, ready, selectValue } from "./fixtures";
import { e2eEnv } from "../support/e2e-env";

test("AI Coding: prompt generation, async worker, report, artifact mode and cancellation", async ({ page }) => {
  const email = await createAccount("ai-coding");
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const [q] = await withAdmin((tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,answer_key,prompt,answer_md)
    VALUES(${owner},'coding',${tx.json({ language: "python", starter: "" })},'读取一行并原样输出。','print(input())') RETURNING id`, owner);
  await mkdir(".tmp", { recursive: true });
  await writeFile(".tmp/e2e-ai-coding-catalog.json", JSON.stringify({ [q.id]: { languages: { python: 71 }, cases: Array.from({ length: 10 }, (_, i) => ({ stdin: String(i), expected: String(i) })) } }));
  await login(page, email);
  await go(page, "/manage/ai/models");
  await ready(page);
  const ownModel = page.locator('section[aria-labelledby="personal-model-heading"]');
  // Not the server's AI_CODING_MODEL (coding-e2e-fixed): the page must show the model the account resolves to.
  await fillControlled(ownModel.getByLabel("模型名称"), "coding-e2e-personal");
  await ownModel.getByLabel("服务地址").fill("http://localhost:3199/anthropic");
  await ownModel.getByLabel("API 密钥").fill("e2e-coding-key");
  await ownModel.getByRole("button", { name: "保存个人模型" }).click();
  await expect(page.getByText("个人模型已保存并选用。")).toBeVisible();
  await go(page, `/questions/${q.id}`);
  await page.getByRole("link", { name: "AI 编程评测", exact: true }).click();
  await expect(page.getByRole("heading", { name: "AI 编程评测", exact: true })).toBeVisible();
  await expect(page.getByText(/固定模型：coding-e2e-personal。/)).toBeVisible();
  await page.getByLabel("你的提示词").fill("Write a Python program that echoes one input line.");
  await page.getByRole("button", { name: "提交评测", exact: true }).click();
  await expect(page.getByRole("heading", { name: /排队中.*提示词.*0\/3/ })).toBeVisible();
  execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/ai-coding-worker.ts", "--once"], { timeout: 30_000, env: {
    ...process.env, ...e2eEnv(), AI_CODING_MODEL: "coding-e2e-fixed", AI_CODING_API_KEY: "e2e-coding-key", AI_CODING_BASE_URL: "http://localhost:3199/anthropic",
    AI_CODING_CATALOG_PATH: ".tmp/e2e-ai-coding-catalog.json", JUDGE_PROVIDER: "http", JUDGE_URL: "http://localhost:3199/judge/run", JUDGE_LOCAL_URL: "",
  } });
  await expect(page.getByRole("heading", { name: /评测完成.*提示词.*3\/3/ })).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toHaveCount(2);
  await page.getByText("第 1 次：10/10 用例通过", { exact: true }).click();
  await expect(page.locator('.cm-content[aria-label="生成的源码"]').first()).toContainText("print(input())");
  await expect(page.getByText("首个未通过的结果：无，全部通过").first()).toBeVisible();
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 }); await noHorizontalOverflow(page);
  await selectValue(page.getByLabel("提交方式"), "artifact");
  const source = page.locator('.cm-content[aria-label="完整源码"]');
  await source.fill("print(999)");
  // What was written stays on this device: other mode, reload.
  await selectValue(page.getByLabel("提交方式"), "prompt");
  await expect(page.getByLabel("你的提示词")).toHaveValue("Write a Python program that echoes one input line.");
  await page.reload();
  await expect(page.getByLabel("你的提示词")).toHaveValue("Write a Python program that echoes one input line.");
  await selectValue(page.getByLabel("提交方式"), "artifact");
  await expect(source).toHaveText("print(999)");
  await page.getByRole("button", { name: "提交评测", exact: true }).click();
  await expect(page.getByRole("heading", { name: /排队中.*源码.*0\/1/ })).toBeVisible();
  await page.getByRole("button", { name: "取消评测", exact: true }).click();
  await expect(page.getByRole("heading", { name: /已取消.*源码/ })).toBeVisible();
});
