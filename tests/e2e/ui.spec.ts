import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createAccount, fillControlled, go, importSampleCsv, login, ready, selectValue } from "./fixtures";

async function batchZip(): Promise<string> {
  // A ZIP with 60 notes: 57 new, 3 named like existing knowledge (stored uncompressed).
  const { zipSync, strToU8 } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < 60; i++) files[`notes/${String(i).padStart(2, "0")}.md`] = strToU8(`# ${i < 3 ? `重名 ${i}` : `批量笔记 ${i}`}\n\n第 ${i} 篇。\n`);
  await mkdir(".tmp", { recursive: true });
  const file = ".tmp/e2e-batch.zip";
  await writeFile(file, zipSync(files, { level: 0 }));
  return file;
}

test("command palette: Ctrl K searches content and opens a result", async ({ page }) => {
  await login(page, await createAccount("palette"));
  await importSampleCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "搜索与跳转" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("搜索").fill("协商缓存");
  await expect(dialog.getByRole("option", { name: /强缓存与协商缓存有什么区别/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  // Answers stay hidden until asked; "练这道题" starts a one-question session.
  await expect(page.getByRole("button", { name: /先想一想，再看答案/ })).toBeVisible();
  await page.getByRole("button", { name: /先想一想，再看答案/ }).click();
  await expect(page.getByRole("heading", { name: "完整答案" })).toBeVisible();
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByText("1 / 1")).toBeVisible();
});

test("batch import of 60 notes is paged and confirmable without scrolling to the end", async ({ page }) => {
  await login(page, await createAccount("batch"));
  for (const i of [0, 1, 2]) {
    await go(page, "/knowledge/new");
    await ready(page);
    await fillControlled(page.getByLabel("标题"), `重名 ${i}`);
    await fillControlled(page.locator("#bodyMd"), "正文");
    await page.getByRole("button", { name: /保存/ }).first().click();
    await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]{36}\?created=1/);
    await expect(page.getByRole("heading", { name: `重名 ${i}` })).toBeVisible();
  }
  await go(page, "/manage/import?type=batch");
  await ready(page);
  await page.locator('input[type="file"]').setInputFiles(await batchZip());
  const confirm = page.getByRole("button", { name: "导入 57 篇" });
  await expect(confirm).toBeInViewport();
  await expect(page.getByText("第 1–10 条，共 60 条")).toBeVisible();
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(page.getByText("第 11–20 条，共 60 条")).toBeVisible();
  await page.getByRole("radio", { name: /同名 3/ }).click();
  await expect(page.getByText("第 1–3 条，共 3 条")).toBeVisible();
  await page.getByRole("button", { name: "全选" }).click();
  await expect(page.getByRole("button", { name: "导入 60 篇" })).toBeInViewport();
  await page.getByRole("button", { name: "只导入不重名的" }).click();
  await page.getByRole("button", { name: "导入 57 篇" }).click();
  await expect(page.getByText("新增 57 条知识点", { exact: false })).toBeVisible();
});

test("我的: streak, goal and destinations; tags can be merged", async ({ page }) => {
  await login(page, await createAccount("me"));
  await importSampleCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("radio", { name: /3 分钟/ }).click();
  await page.getByRole("button", { name: "开始复习" }).click();
  await page.getByRole("button", { name: "查看要点" }).click();
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByText("2 / 3")).toBeVisible();
  await go(page, "/me");
  await expect(page.getByRole("img", { name: "今日 1 / 10" })).toBeVisible();
  await expect(page.getByText("天连续")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /错题本/ })).toBeVisible();

  await go(page, "/manage/tags");
  await ready(page);
  await fillControlled(page.getByLabel("搜索标签"), "渲染");
  await page.getByRole("button", { name: "编辑 渲染" }).click();
  await page.getByRole("dialog", { name: "编辑标签" }).getByLabel("名称").fill("性能");
  await page.getByRole("dialog", { name: "编辑标签" }).getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("dialog", { name: /合并到「性能」/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "合并", exact: true }).click();
  await expect(page.getByText("已合并到「性能」")).toBeVisible();
  await fillControlled(page.getByLabel("搜索标签"), "渲染");
  await expect(page.getByText("没有匹配的标签")).toBeVisible();
});

test("pagination: page size, numbered pages and jumping keep the list's filters", async ({ page }) => {
  await login(page, await createAccount("pages"));
  await importSampleCsv(page);
  await go(page, "/questions?sort=created");
  await ready(page);
  const pager = page.getByRole("navigation", { name: "分页" });
  // 10 per page by default.
  await expect(pager.getByText("第 1–10 道，共 20 道")).toBeVisible();
  await pager.getByRole("link", { name: "第 2 页" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page).toHaveURL(/sort=created/);
  await expect(pager.getByText("第 11–20 道，共 20 道")).toBeVisible();
  await expect(pager.getByRole("button", { name: "第 2 页" })).toHaveAttribute("aria-current", "page");
  await selectValue(pager.getByLabel("每页条数"), "20");
  await expect(page).toHaveURL(/size=20/);
  await expect(page).toHaveURL(/sort=created/);
  await expect(pager.getByText("第 1–20 道，共 20 道")).toBeVisible();
  await selectValue(pager.getByLabel("每页条数"), "10");
  await expect(page).not.toHaveURL(/size=/);
});
