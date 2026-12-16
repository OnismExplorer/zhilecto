import { expect, test } from "@playwright/test";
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
