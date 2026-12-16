import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, login, ready, reload } from "./fixtures";

test("import 20 → practise 5 → refresh mid-way → skip → pause → continue → records", async ({ page }) => {
  const email = await createAccount("resume");
  await login(page, email);
  await importSampleCsv(page);

  await go(page, "/today");
  await expect(page.getByText("今日可学新题")).toBeVisible();
  await page.getByRole("button", { name: "开始复习" }).click();
  await expect(page.getByText("1 / 5")).toBeVisible();

  const prompts: string[] = [];
  const currentPrompt = () => page.locator("article .prose-question").innerText();

  prompts.push(await currentPrompt());
  await page.getByRole("button", { name: "查看要点" }).click();
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByText("2 / 5")).toBeVisible();
  prompts.push(await currentPrompt());
  await page.keyboard.press("Space");
  await page.keyboard.press("2"); // 模糊
  await expect(page.getByText("3 / 5")).toBeVisible();

  // Refresh: continues from the last successfully saved position.
  await reload(page);
  await expect(page.getByText("3 / 5")).toBeVisible();
  const skipped = await currentPrompt();
  await page.getByRole("button", { name: "跳过本题" }).click();
  await expect(page.getByText("4 / 5")).toBeVisible();

  await page.getByRole("button", { name: "暂停并退出" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText("继续上次的练习")).toBeVisible();
  await expect(page.getByText(/已完成 3 \/ 5 道/)).toBeVisible();
  await page.getByRole("link", { name: "继续" }).click();
  await expect(page.getByText("4 / 5")).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "查看要点" }).click();
    await page.getByRole("button", { name: /不会/ }).click();
  }
  await expect(page.getByText(/已自评 4 道 · 跳过 1 道/)).toBeVisible();
  await ready(page); // the summary refreshes its data once; let it settle before leaving

  // Rated questions have history and a next review; the skipped one has no record.
  await go(page, `/questions?q=${encodeURIComponent(prompts[0].slice(0, 12))}`);
  await page.getByRole("link", { name: prompts[0].slice(0, 12) }).first().click();
  await expect(page.getByText(/明天 \d\d:\d\d/)).toBeVisible();
  await go(page, `/questions?q=${encodeURIComponent(skipped.slice(0, 12))}`);
  await page.getByRole("link", { name: skipped.slice(0, 12) }).first().click();
  await expect(page.getByText("还没有自评记录。")).toBeVisible();

  // Today reflects the server state.
  await go(page, "/today");
  await expect(page.getByText("继续上次的练习")).toHaveCount(0);
  await expect(page.getByText("今日已自评").locator("..")).toContainText("4");
});

test("archived questions do not enter a new practice queue", async ({ page }) => {
  const email = await createAccount("archive");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page); // fill only after hydration (slower engines)
  await page.getByLabel("题干").fill("将被归档的题");
  await page.locator("#answerMd").fill("答案");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();
  await page.getByRole("button", { name: "归档" }).click();
  await expect(page.getByText("这道题已归档")).toBeVisible();
  await go(page, "/today");
  await expect(page.getByText("题库还是空的")).toBeVisible();
  await go(page, "/questions?status=archived");
  await expect(page.getByRole("link", { name: /将被归档的题/ })).toBeVisible();
});

test("offline: banner appears, rating is not saved, retry after reconnecting saves once", async ({ page, context }) => {
  const email = await createAccount("offline");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page); // fill only after hydration (slower engines)
  await page.getByLabel("题干").fill("断网时的自评");
  await page.locator("#answerMd").fill("答案");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();
  await go(page, "/today");
  await page.getByRole("button", { name: "开始复习" }).click();
  await page.getByRole("button", { name: "查看要点" }).click();

  await context.setOffline(true);
  await expect(page.getByText("网络已断开", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByText("网络连接失败", { exact: false })).toBeVisible();
  await expect(page.getByText("这一组完成了")).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByText("网络已断开", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByText(/已自评 1 道/)).toBeVisible();
  await ready(page);
  await go(page, "/questions");
  await page.getByRole("link", { name: /断网时的自评/ }).click();
  await expect(page.locator("aside li")).toHaveCount(1); // exactly one rating in the history
});
