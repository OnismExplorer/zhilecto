import { expect, test } from "@playwright/test";
import { createAccount, go, login, ready } from "./fixtures";

test("shared bank: publish, share read-only, subscribe from another account, sync an update", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await login(owner, await createAccount("bank-owner"));
  await go(owner, "/banks");
  await ready(owner);
  await owner.getByLabel("名称").fill("前端精选");
  await owner.getByRole("button", { name: "创建" }).click();
  await expect(owner.getByRole("heading", { name: "前端精选" })).toBeVisible();
  await owner.getByRole("button", { name: "新题" }).click();
  await owner.getByLabel("题干").fill("事件循环中微任务何时执行？");
  await owner.locator("#bq-a-new").fill("每个宏任务结束后清空微任务队列。");
  await owner.getByRole("button", { name: "保存", exact: true }).click();
  await expect(owner.getByText("事件循环中微任务何时执行？")).toBeVisible();
  // The two links say what they make; the read-only one needs no confirmation.
  await expect(owner.getByRole("button", { name: "生成编辑邀请" })).toBeVisible();
  await owner.getByRole("button", { name: "生成只读链接" }).click();
  const shareUrl = await owner.getByLabel("公开分享（只读）", { exact: true }).inputValue();
  expect(shareUrl).toMatch(/\/s\/[\w-]{16,}$/);

  // Anyone with the link can read it.
  const anonCtx = await browser.newContext();
  const anon = await anonCtx.newPage();
  await go(anon, shareUrl);
  await expect(anon.getByRole("heading", { name: "前端精选" })).toBeVisible();
  await anon.getByText("查看要点与答案").click();
  await expect(anon.getByText("每个宏任务结束后清空微任务队列。")).toBeVisible();
  await expect(anon.getByRole("link", { name: "登录后订阅到我的题库" })).toBeVisible();

  // A second account subscribes: the question is copied into its private library.
  const readerCtx = await browser.newContext();
  const reader = await readerCtx.newPage();
  await login(reader, await createAccount("bank-reader"));
  await go(reader, shareUrl);
  await reader.getByRole("button", { name: "订阅到我的题库" }).click();
  await expect(reader.getByText("已是最新")).toBeVisible();
  await go(reader, "/questions");
  await expect(reader.getByText("事件循环中微任务何时执行？")).toBeVisible();

  // The owner improves the answer; the subscriber syncs it.
  await owner.getByText("事件循环中微任务何时执行？").click();
  await owner.getByRole("button", { name: "编辑", exact: true }).click();
  await owner.locator('[id^="bq-a-"]').first().fill("每个宏任务结束后、渲染前清空微任务队列。");
  await owner.getByRole("button", { name: "保存", exact: true }).click();
  await go(reader, "/banks");
  await expect(reader.getByText("1 项可同步")).toBeVisible();
  await reader.getByRole("link", { name: /前端精选/ }).click();
  await reader.getByRole("button", { name: "同步", exact: true }).click();
  await expect(reader.getByText("新增 0 道，更新 1 道")).toBeVisible();

  // Closing the link ends anonymous access.
  await owner.getByRole("button", { name: "关闭只读链接" }).click();
  await expect(owner.getByLabel("公开分享（只读）", { exact: true })).toHaveCount(0);
  const gone = await go(anon, shareUrl);
  expect(gone?.status()).toBe(404);
  await Promise.all([ownerCtx.close(), anonCtx.close(), readerCtx.close()]);
});
