import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login, PASSWORD, ready } from "./fixtures";

test("CSV preview does not write; errors show line numbers; fixed file imports", async ({ page }) => {
  const email = await createAccount("import");
  await login(page, email);
  await go(page, "/manage/import");
  await ready(page);
  const bad = "prompt,answer_md,difficulty\n第一题,答案,easy\n第二题,,medium\n第三题,答案,expert\n";
  await page.locator('input[type="file"]').setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from(bad) });
  await expect(page.getByText("发现 2 处错误")).toBeVisible();
  await expect(page.getByRole("cell", { name: "第 3 行" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "第 4 行" })).toBeVisible();
  await expect(page.getByText(/expert/)).toBeVisible();
  await expect(page.getByRole("button", { name: "确认导入" })).toBeDisabled();

  await go(page, "/questions");

  await ready(page);
  await expect(page.getByText("还没有题目")).toBeVisible();

  await go(page, "/manage/import");

  await ready(page);
  const good = bad.replace("第二题,,", "第二题,补上的答案,").replace("expert", "hard");
  await page.locator('input[type="file"]').setInputFiles({ name: "good.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(page.getByText("3 行有效 · 0 处错误")).toBeVisible();
  await page.getByRole("button", { name: "确认导入" }).click();
  await expect(page.getByText("新增 3 道 · 覆盖 0 道 · 跳过 0 道")).toBeVisible();

  // Re-importing the same file flags duplicates and skips them by default.
  await page.getByRole("button", { name: "继续导入" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "good.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(page.getByText("3 道疑似重复")).toBeVisible();
  await page.getByRole("button", { name: "确认导入" }).click();
  await expect(page.getByText("新增 0 道 · 覆盖 0 道 · 跳过 3 道")).toBeVisible();
});

test("full backup (ZIP) restores into an empty account; accounts stay isolated", async ({ page, context }) => {
  const a = await createAccount("backup-a");
  const b = await createAccount("backup-b");
  await login(page, a);
  await importSampleCsv(page);
  await go(page, "/questions?size=30");
  await ready(page);
  await page.getByRole("link", { name: /强缓存与协商缓存/ }).click();
  await page.waitForURL(/\/questions\/[0-9a-f-]{36}$/);
  const aQuestionUrl = page.url();

  await go(page, "/manage/backup");

  await ready(page);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: /完整备份（ZIP）/ }).click();
  const file = await (await download).path();

  expect((await download).suggestedFilename()).toMatch(/^zhilecto-backup-.*\.zip$/);
  // A non-empty account is offered a merge instead of an exact restore.
  await expect(page.getByText("当前账号已有内容", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "退出登录" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await context.clearCookies();
  await page.getByLabel("邮箱").fill(b);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/today$/);

  // B cannot open A's question.
  await go(page, aQuestionUrl);
  await ready(page);
  await expect(page.getByText("找不到这个页面")).toBeVisible();

  await go(page, "/manage/backup");

  await ready(page);
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole("button", { name: "确认恢复" })).toBeEnabled();
  await expect(page.locator("dl")).toContainText("题目");
  await page.getByRole("button", { name: "确认恢复" }).click();
  await expect(page.getByText("恢复完成", { exact: false })).toBeVisible();
  await go(page, "/questions"); // retried if the live-sync refresh after the restore interrupts it
  await ready(page);
  await expect(page.getByText("共 20 道", { exact: true })).toBeVisible();
  await go(page, "/manage/topics");
  await ready(page);
  await expect(page.getByText("计算机网络")).toBeVisible();
});

test("merging the same backup: skipping duplicates still lists the plans, interviews and exams it adds", async ({ page }) => {
  const email = await createAccount("backup-merge");
  await login(page, email);
  await importSampleCsv(page);
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin(async (tx) => {
    await tx`INSERT INTO study_plans (id, owner_id, name) VALUES (${randomUUID()}, ${u.id}, ${"合并测试计划"})`;
  }, u.id);

  await go(page, "/manage/backup");
  await ready(page);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: /完整备份（ZIP）/ }).click();
  const file = await (await download).path();
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole("button", { name: "确认合并" })).toBeEnabled();
  await expect(page.getByRole("group", { name: "重复的题目和知识点" })).toContainText("这个选项只处理这些题目和知识点");
  const adds = page.getByRole("region", { name: "确认后将新增" });
  await expect(adds.getByRole("listitem").filter({ hasText: "题目" })).toContainText("0 道");
  await expect(adds.getByRole("listitem").filter({ hasText: "学习计划" })).toContainText("1 个");
  await expect(adds).toContainText("学习计划不参与重复判断");
  // Keeping both counts every question again.
  await page.getByRole("radio", { name: /保留两份/ }).click();
  await expect(adds.getByRole("listitem").filter({ hasText: "题目" })).toContainText("20 道");
  await page.getByRole("radio", { name: /^跳过重复的题目和知识点/ }).click();
  await page.getByRole("button", { name: "确认合并" }).click();
  await expect(page.getByText("合并完成", { exact: false })).toBeVisible();
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM study_plans WHERE owner_id = ${u.id}`, u.id);
  expect(Number(n)).toBe(2);
});
