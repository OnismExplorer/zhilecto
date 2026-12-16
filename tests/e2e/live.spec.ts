import { expect, test } from "@playwright/test";
import { createAccount, go, login, ready } from "./fixtures";

test("live sync: a question added on one device appears on another without reloading", async ({ browser }) => {
  const email = await createAccount("live");
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await login(a, email);
  await login(b, email);
  await go(b, "/questions");
  await expect(b.getByText("还没有题目")).toBeVisible();

  await go(a, "/questions/new");

  await ready(a); // fill only after hydration (slower engines)
  await a.getByLabel("题干").fill("实时同步测试题");
  await a.locator("#answerMd").fill("答案");
  await a.getByRole("button", { name: "保存题目" }).click();
  await expect(a).toHaveURL(/\/questions\/[0-9a-f-]{36}/);

  // Device B was never reloaded.
  await expect(b.getByText("实时同步测试题")).toBeVisible({ timeout: 10_000 });
});
