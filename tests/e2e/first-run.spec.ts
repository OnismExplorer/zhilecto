import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready, userId } from "./fixtures";

test("试练 1 道示例题: the real practice steps on an empty account, nothing saved", async ({ page }) => {
  const email = await createAccount("first-run-sample");
  await login(page, email);
  await expect(page.getByText("题库还是空的")).toBeVisible();
  await page.getByRole("link", { name: "试练 1 道示例题" }).click();
  await expect(page).toHaveURL(/\/try$/);
  await ready(page);
  await expect(page.getByText("示例题 · 不会保存")).toBeVisible();
  await expect(page.getByRole("button", { name: /不会/ })).toHaveCount(0); // ratings come after the answer
  await page.getByLabel(/先试着回答/).fill("DNS、TCP、HTTP、渲染");
  await page.getByRole("button", { name: "查看要点" }).click();
  await expect(page.getByText("DNS 解析", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: /不会/ }).click();
  await expect(page.getByRole("heading", { name: "你选了「不会」" })).toBeVisible();
  await expect(page.getByText("10 分钟后")).toBeVisible();
  await expect(page.getByText("你的题库、复习计划和今日目标都没有变化")).toBeVisible();
  // A different rating can still be chosen.
  await page.getByRole("button", { name: "换一个自评" }).click();
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByRole("heading", { name: "你选了「熟悉」" })).toBeVisible();
  // Where one's own questions come from.
  await expect(page.getByRole("link", { name: /新增一道题/ })).toHaveAttribute("href", "/questions/new");
  await expect(page.getByRole("link", { name: /批量导入/ })).toHaveAttribute("href", "/manage/import");

  // Nothing was written: the library and today are as before.
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs l JOIN users u ON u.id = l.owner_id WHERE u.email = ${email}`);
  expect(Number(n)).toBe(0);
  await page.getByRole("link", { name: "回到今日" }).click();
  await expect(page.getByText("题库还是空的")).toBeVisible();
  await go(page, "/questions");
  await expect(page.getByText("还没有题目")).toBeVisible();
  await expect(page.getByRole("link", { name: "试练 1 道示例题" })).toBeVisible();
});

test("按计划复习: a question rated 不会 is due later today, not done; it turns ready by itself", async ({ page }) => {
  // Ten minutes after 23:50 is tomorrow: the case is covered by the unit tests, not here.
  const local = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  test.skip(local >= "23:45", "too close to local midnight");
  const email = await createAccount("later-today");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("题干").fill("进程和线程有什么区别？");
  await page.locator("#answerMd").fill("进程是资源分配的单位，线程是调度的单位。");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();

  await go(page, "/today");
  await ready(page);
  await page.getByRole("button", { name: /开始复习/ }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await page.getByRole("button", { name: "查看要点" }).click();
  await page.getByRole("button", { name: /不会/ }).click();
  await expect(page.getByRole("heading", { name: "这一组完成了" })).toBeVisible();

  await go(page, "/today");
  await ready(page);
  // 按计划复习 stays selected and says when, instead of 今日已完成.
  const review = page.getByRole("radio", { name: /按计划复习/ });
  await expect(review).toBeChecked();
  await expect(review).toContainText(/稍后 1 道 · \d\d:\d\d/);
  await expect(page.getByRole("heading", { name: /下一道在 今天 \d\d:\d\d 到期/ })).toBeVisible();
  await expect(page.getByText("今天稍后还有 1 道")).toBeVisible();
  await expect(page.getByText("今天的复习已全部完成")).toHaveCount(0);
  // 自由练习 is one click away.
  await page.getByRole("button", { name: "先去自由练习" }).click();
  await expect(page.getByRole("radio", { name: /自由练习/ })).toBeChecked();

  // Bring the due time to 20 s from now: the page turns to 开始复习 without a reload.
  const uid = await userId(email);
  await withAdmin((tx) => tx`UPDATE review_states SET due_at = ${new Date(Date.now() + 20_000)} WHERE owner_id = ${uid}`);
  await go(page, "/today");
  await ready(page);
  await expect(page.getByRole("heading", { name: /下一道在 今天/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /开始复习 · 1 道/ })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("radio", { name: /按计划复习/ })).toContainText("1 道可做");
});

test("站点后台: administrators see a way into the console from the first screen; others do not", async ({ page, browser }) => {
  const adminEmail = await createAccount("site-admin", { admin: true });
  await login(page, adminEmail);
  const entry = page.getByRole("link", { name: /站点后台/ });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText("超级管理员");
  await entry.click();
  await expect(page).toHaveURL(/\/admin$/);

  const ctx = await browser.newContext();
  const plain = await ctx.newPage();
  await login(plain, await createAccount("site-plain"));
  await expect(plain.getByRole("link", { name: /站点后台/ })).toHaveCount(0);
  await go(plain, "/manage");
  await expect(plain.getByRole("link", { name: /站点后台/ })).toHaveCount(0);
  await ctx.close();
});
