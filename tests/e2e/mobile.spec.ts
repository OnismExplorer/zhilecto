import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, importTypedCsv, login, noHorizontalOverflow, ready } from "./fixtures";

test("390px: the core learning flow works on a phone and nothing overflows", async ({ page }) => {
  const email = await createAccount("mobile");
  await login(page, email);
  await importSampleCsv(page);

  for (const path of ["/today", "/questions", "/knowledge", "/manage", "/manage/import", "/manage/backup", "/manage/settings", "/manage/settings/appearance", "/manage/settings/account", "/manage/ai/models", "/questions/new"]) {
    await go(page, path);
    await noHorizontalOverflow(page);
  }

  // Bottom navigation targets are at least 44px tall.
  const nav = page.getByRole("navigation", { name: "主导航" }).last();
  for (const box of await nav.getByRole("link").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
    expect(box).toBeGreaterThanOrEqual(44);
  }

  await go(page, "/today");
  await page.getByRole("radio", { name: /3 分钟/ }).click();
  await page.getByRole("button", { name: "开始复习" }).click();
  await expect(page.getByText("1 / 3")).toBeVisible();
  await noHorizontalOverflow(page);
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "查看要点" }).tap();
    await page.getByRole("button", { name: "展开完整解析" }).tap();
    await noHorizontalOverflow(page); // long code blocks scroll inside their own box
    await page.getByRole("button", { name: /模糊/ }).tap();
  }
  await expect(page.getByText(/已自评 3 道/)).toBeVisible();
});

test("320px: core pages have no page-level horizontal overflow", async ({ page }) => {
  const email = await createAccount("narrow");
  await page.setViewportSize({ width: 320, height: 640 });
  await login(page, email);
  await importSampleCsv(page);
  // Imported questions can share a timestamp, so their order varies: show all 20 on one page.
  await go(page, "/questions?size=30");
  await page.getByRole("link", { name: /从输入 URL 到页面显示/ }).click();
  await noHorizontalOverflow(page);
  for (const path of ["/today", "/questions", "/knowledge", "/knowledge/new", "/manage", "/manage/import", "/manage/backup"]) {
    await go(page, path);
    await noHorizontalOverflow(page);
  }
  await go(page, "/today");
  await page.getByRole("button", { name: "开始复习" }).click();
  await page.getByRole("button", { name: "查看要点" }).click();
  await noHorizontalOverflow(page);
});

test("phones: coding questions are unchecked by default; exams, wrong book and graph fit the screen", async ({ page }) => {
  const email = await createAccount("mobile-types");
  await login(page, email);
  await importTypedCsv(page);
  await go(page, "/today");
  await ready(page);
  await expect(page.getByRole("button", { name: "编程题" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("已为移动设备默认排除编程题")).toBeVisible();
  await page.getByRole("button", { name: "编程题" }).tap();
  await expect(page.getByText("建议取消勾选“编程题”", { exact: false })).toBeVisible();
  for (const path of ["/exams", "/exams/new", "/wrong", "/graph"]) {
    await go(page, path);
    await ready(page);
    await noHorizontalOverflow(page);
  }
  await go(page, "/exams/new");
  await ready(page);
  await expect(page.getByRole("button", { name: "编程题" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /开始考试/ }).tap();
  await expect(page.getByRole("button", { name: /答题卡/ })).toBeVisible();
  await noHorizontalOverflow(page);
});
