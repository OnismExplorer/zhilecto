import { expect, test } from "@playwright/test";
import { withAdmin, withUser } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready } from "./fixtures";

test("问资料: an answer with sources, a follow-up, the passage on its page, and keeping it", async ({ page }) => {
  const email = await createAccount("ask", { sharedModel: true });
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const filler = Array.from({ length: 30 }, (_, i) => `第 ${i} 段背景介绍，与问题没有关系。`).join("\n\n");
  const bodyMd = `## 背景\n\n${filler}\n\n## 四次挥手\n\n主动关闭的一方最后停在 **TIME_WAIT**，等待 2MSL，挥手才算结束。`;
  await withUser(owner, (tx) => tx`INSERT INTO knowledge_items (owner_id, title, summary, body_md, source_note, created_at, updated_at) VALUES (${owner}, ${"TCP 笔记"}, ${""}, ${bodyMd}, ${""}, ${tx.now}, ${tx.now})`);
  await login(page, email);

  // From the search box.
  await go(page, "/today");
  await ready(page);
  await page.keyboard.press("/");
  await page.getByRole("textbox", { name: "搜索" }).or(page.getByRole("searchbox", { name: "搜索" })).first().fill("TCP 挥手怎么讲的");
  await page.getByRole("option", { name: /问资料：/ }).click();
  await expect(page.getByText("你在「TCP 笔记」里记过")).toBeVisible();
  await expect(page).toHaveURL(/\/ask$/);
  const sources = page.getByRole("region", { name: "出处" });
  await expect(sources.getByRole("link")).toHaveCount(1);
  await expect(sources).toContainText("四次挥手");
  await expect(page.locator(".zl-cites a")).toHaveText(["1"]);
  await expect(page.locator(".zl-cites code")).toHaveText("arr[1]");
  await noHorizontalOverflow(page);

  // Enter sends a follow-up, which knows the turn before.
  await page.locator("#ask-text").fill("那 TIME_WAIT 呢？");
  await page.keyboard.press("Enter");
  await expect(page.getByText("（接着第 1 轮）")).toBeVisible();

  // The citation leads to the passage; coming back keeps the conversation.
  await page.locator(".zl-cites a").last().click();
  await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]+\?find=/);
  await expect(page.getByText("主动关闭的一方最后停在")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => CSS.highlights.has("zl-found"))).toBe(true);
  await page.goBack();
  await expect(page.getByText("（接着第 1 轮）")).toBeVisible();

  await page.getByRole("button", { name: "存为知识点" }).last().click();
  await expect(page.getByText("已存为知识点").first()).toBeVisible();
  await page.getByRole("link", { name: "已存为知识点" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("那 TIME_WAIT 呢？");
  await expect(page.getByRole("link", { name: "TCP 笔记" })).toBeVisible();

  // Nothing found: no call, and it says so.
  await go(page, "/ask");
  await ready(page);
  await page.getByRole("button", { name: "开始新的对话" }).click();
  await expect(page.getByText("问问自己记过的东西")).toBeVisible();
  await page.locator("#ask-text").fill("量子纠缠");
  await page.getByRole("button", { name: "提问" }).click();
  await expect(page.getByText("没有找到和这个问题有关的内容")).toBeVisible();
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE owner_id = ${owner} AND feature = 'ask'`);
  expect(Number(n)).toBe(2);
});

test("问资料 without a model says how to get one", async ({ page }) => {
  await login(page, await createAccount("ask-off"));
  await go(page, "/ask");
  await expect(page.getByRole("link", { name: "去设置模型" })).toBeVisible();
});
