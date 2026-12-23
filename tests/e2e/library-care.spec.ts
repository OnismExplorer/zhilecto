import { expect, test } from "@playwright/test";
import { createAccount, go, importTypedCsv, login, ready } from "./fixtures";

test("deleted questions go to the trash, can be undone, restored and deleted for good", async ({ page }) => {
  await login(page, await createAccount("trash"));
  await importTypedCsv(page);
  await go(page, "/questions");
  await ready(page);
  const rows = page.getByRole("main").getByRole("listitem");
  const all = await rows.count();
  expect(all).toBeGreaterThan(2);

  // From its own page, and back with 撤销.
  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  const url = page.url();
  await ready(page);
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page).toHaveURL(/\/questions$/);
  await expect(rows).toHaveCount(all - 1);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(rows).toHaveCount(all);

  // Several at once.
  await ready(page);
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  await page.getByRole("button", { name: /更多/ }).click();
  await page.getByRole("menuitem", { name: /删除/ }).click();
  await expect(rows).toHaveCount(all - 2);

  // In the trash: the item's page offers only 恢复 and 彻底删除; its edit page leads back there.
  await go(page, "/manage");
  await page.getByRole("link", { name: /回收站/ }).click();
  await ready(page);
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("还剩 30 天")).toHaveCount(2);
  await go(page, `${new URL(url).pathname}/edit`);
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  await expect(page.getByText("这道题在回收站中")).toBeVisible();
  await expect(page.getByRole("button", { name: "归档" })).toHaveCount(0);
  await ready(page);
  await page.getByRole("button", { name: "恢复" }).click();
  await expect(page.getByRole("button", { name: "归档" })).toBeVisible();

  await go(page, "/manage/trash");
  await ready(page);
  await expect(rows).toHaveCount(1);
  await rows.first().getByRole("checkbox").check();
  await page.getByRole("button", { name: "彻底删除", exact: true }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("无法恢复");
  await dialog.getByRole("button", { name: "彻底删除" }).click();
  await expect(page.getByText("没有删除的题目")).toBeVisible();
  await go(page, "/questions");
  await expect(rows).toHaveCount(all - 1);
});

test("a sidebar change made right before a reload is not lost", async ({ page }) => {
  await login(page, await createAccount("sidebar-reload"));
  await ready(page);
  const nav = page.getByRole("navigation", { name: "主导航" }).first();
  // The save never reaches the server before the page goes away.
  await page.route("**/*", (route) => (route.request().method() === "POST" ? new Promise<void>(() => {}) : route.continue()));
  await nav.getByRole("button", { name: "进阶" }).click();
  await expect(nav.getByRole("link", { name: "学习计划" })).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await ready(page);
  await expect(nav.getByRole("link", { name: "学习计划" })).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await ready(page);
  await expect(nav.getByRole("link", { name: "学习计划" })).toHaveCount(0);
});
