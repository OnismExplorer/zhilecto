import { expect, test } from "@playwright/test";
import { createAccount, go, importTypedCsv, login, noHorizontalOverflow, ready, snap } from "./fixtures";

test("phones: the trash fits the screen and restores by touch", async ({ page }) => {
  await login(page, await createAccount("mobile-trash"));
  await importTypedCsv(page);
  await go(page, "/questions");
  await ready(page);
  const rows = page.getByRole("main").getByRole("listitem");
  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  await ready(page);
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page).toHaveURL(/\/questions$/);
  await go(page, "/manage/trash");
  await ready(page);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 780 });
    await noHorizontalOverflow(page);
    await snap(page, `m-trash-${width}`);
  }
  await rows.first().getByRole("button", { name: /^恢复/ }).click();
  await expect(page.getByText("没有删除的题目")).toBeVisible();
});

test("phones: 系统状态 and AI 用量 fit the screen", async ({ page }) => {
  await login(page, await createAccount("mobile-ops", { admin: true }));
  for (const path of ["/admin/system", "/admin/ai/usage", "/admin/ai"]) {
    await go(page, path);
    await ready(page);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await noHorizontalOverflow(page);
      await snap(page, `m${path.replaceAll("/", "-")}-${width}`);
    }
  }
});
