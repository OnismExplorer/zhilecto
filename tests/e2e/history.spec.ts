import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

const longAgo = () => new Date(Date.now() - 60 * 60_000);

test("question history: an edit keeps the earlier answer, the change is marked, and it can be restored", async ({ page }) => {
  const email = await createAccount("history");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("题干").fill("闭包是什么？");
  await page.locator("#answerMd").fill("函数和它创建时的词法环境。\n第二段保持不变。");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();
  const id = /\/questions\/([0-9a-f-]{36})/.exec(page.url())![1];
  await expect(page.getByText("修改并保存后，修改前的内容会保留在这里")).toBeVisible();

  // An edit in a later session (the last change was an hour ago).
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin((tx) => tx`UPDATE questions SET updated_at = ${longAgo()} WHERE id = ${id}`, owner);
  await go(page, `/questions/${id}/edit`);
  await ready(page);
  await page.locator("#answerMd").fill("函数和它创建时所在的词法环境。\n第二段保持不变。");
  await page.getByRole("button", { name: "保存修改" }).click();
  // A changed answer comes back with ?answerChanged=1 (the progress hint only shows once reviewed).
  await expect(page).toHaveURL(new RegExp(`/questions/${id}\\?answerChanged=1$`));

  await page.getByRole("link", { name: "1 个较早版本" }).click();
  await expect(page.getByRole("heading", { name: "历史版本" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "第 1 版与当前版本的不同" })).toBeVisible();
  const diff = page.locator("#compare");
  await expect(diff.getByRole("heading", { name: "完整答案" })).toBeVisible();
  // The changed characters themselves are marked; the unchanged paragraph is not.
  await expect(diff.locator("mark", { hasText: "所在" })).toBeVisible();
  await expect(diff.getByText("第二段保持不变。")).toBeVisible();
  await expect(diff.getByText(/没有变化：.*题干/)).toBeVisible();

  await page.getByRole("button", { name: "恢复到这个版本" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "恢复" }).click();
  await expect(page).toHaveURL(new RegExp(`/questions/${id}$`));
  await expect(page.getByText("已恢复到第 1 版")).toBeVisible();
  // The version it replaced is in the history too.
  await expect(page.getByRole("link", { name: "2 个较早版本" })).toBeVisible();
  await go(page, `/questions/${id}/history`);
  await expect(page.getByRole("link", { name: /第 2 版/ })).toBeVisible();
  const restored = await withAdmin((tx) => tx<{ answerMd: string }[]>`SELECT answer_md FROM questions WHERE id = ${id}`, owner);
  expect(restored[0].answerMd).toBe("函数和它创建时的词法环境。\n第二段保持不变。");
});

test("knowledge history is linked from the note once it has one", async ({ page }) => {
  const email = await createAccount("history-k");
  await login(page, email);
  await go(page, "/knowledge/new");
  await ready(page);
  await page.getByLabel("标题").fill("事件循环");
  await page.locator("#bodyMd").fill("宏任务与微任务。");
  await page.getByRole("button", { name: "保存知识点" }).click();
  await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]{36}\?created=1/);
  const id = /\/knowledge\/([0-9a-f-]{36})/.exec(page.url())![1];
  await expect(page.getByRole("link", { name: /历史版本/ })).toHaveCount(0);

  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin((tx) => tx`UPDATE knowledge_items SET updated_at = ${longAgo()} WHERE id = ${id}`, owner);
  await go(page, `/knowledge/${id}/edit`);
  await ready(page);
  await page.locator("#bodyMd").fill("宏任务、微任务与渲染时机。");
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.getByText("修改已保存并同步。")).toBeVisible();
  await page.getByRole("link", { name: "历史版本（1）" }).click();
  await expect(page.locator("#compare").getByRole("heading", { name: "正文" })).toBeVisible();
});
