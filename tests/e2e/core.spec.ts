import { expect, test } from "@playwright/test";
import { createAccount, expireSessions, fillControlled, go, login, ready, reload } from "./fixtures";

test("login → knowledge → linked question → search → practice → self-rating", async ({ page }) => {
  const email = await createAccount("core");
  await login(page, email);
  await expect(page.getByText("题库还是空的")).toBeVisible();
  await expect(page.getByRole("link", { name: "新增题目" })).toBeVisible();
  await expect(page.getByRole("link", { name: "批量导入" })).toBeVisible();
  await expect(page.getByRole("link", { name: "试练 1 道示例题" })).toBeVisible();

  // Knowledge item
  await go(page, "/knowledge/new");
  await ready(page);
  await page.getByLabel("标题").fill("HTTP 缓存");
  await page.getByLabel("一句话总结").fill("先强缓存，后协商缓存。");
  await page.locator("#bodyMd").fill("## 强缓存\n\n不发请求直接使用本地副本。\n\n```js\nconst x = 1;\n```");
  await page.getByRole("button", { name: "保存知识点" }).click();
  await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]{36}\?created=1/);
  await expect(page.getByRole("heading", { name: "HTTP 缓存" })).toBeVisible();

  // Question linked to it (pre-filled from the knowledge page)
  await page.getByRole("link", { name: "为此新增题目" }).click();
  await expect(page.getByText("HTTP 缓存").first()).toBeVisible();
  await page.getByLabel("题干").fill("强缓存与协商缓存有什么区别？");
  await page.locator("#keyPointsMd").fill("- 是否向服务器验证");
  await page.locator("#answerMd").fill("强缓存不发请求；协商缓存返回 304。");
  await page.getByLabel("标签").fill("HTTP,");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();
  await expect(page.getByRole("link", { name: /HTTP 缓存/ })).toBeVisible();

  // Search (URL-synced)
  await go(page, "/questions");
  await ready(page);
  await fillControlled(page.getByRole("searchbox", { name: "搜索", exact: true }), "协商");
  await page.getByRole("searchbox", { name: "搜索", exact: true }).press("Enter");
  await expect(page).toHaveURL(/q=%E5%8D%8F%E5%95%86/);
  await reload(page);
  await expect(page.getByRole("searchbox", { name: "搜索", exact: true })).toHaveValue("协商");
  await expect(page.getByRole("link", { name: /强缓存与协商缓存有什么区别/ })).toBeVisible();

  // Practice from today: one click (5 minutes is preselected)
  await go(page, "/today");
  await ready(page);
  await page.getByRole("button", { name: "开始复习" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: /熟悉/ })).toHaveCount(0); // hidden until the answer is revealed
  await page.getByRole("button", { name: "查看要点" }).click();
  await expect(page.getByText("是否向服务器验证")).toBeVisible();
  await page.getByRole("button", { name: "展开完整解析" }).click();
  await expect(page.getByText("协商缓存返回 304")).toBeVisible();

  // Related knowledge opens in context and returns to the same question
  await page.getByRole("button", { name: "HTTP 缓存" }).click();
  await expect(page.getByRole("dialog")).toContainText("不发请求直接使用本地副本");
  await page.getByRole("button", { name: "返回题目" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("协商缓存返回 304")).toBeVisible();

  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByRole("heading", { name: "这一组完成了" })).toBeVisible();
  await expect(page.getByText(/已自评 1 道 · 跳过 0 道/)).toBeVisible();
  // Only self-rated: shown as mastery (not right / wrong), with when it comes back.
  await expect(page.getByText("掌握度按自评折算", { exact: false })).toBeVisible();
  await expect(page.getByText("掌握度 %")).toBeVisible();
  await expect(page.getByText("正确率 %")).toHaveCount(0);
  const next = page.getByRole("region", { name: "下次复习" });
  await expect(next).toContainText("「熟悉」1 道");
  await expect(next).toContainText(/明天 \d\d:\d\d/);

  // Record and next review on the detail page
  await go(page, "/questions");
  await ready(page);
  await page.getByRole("link", { name: /强缓存与协商缓存有什么区别/ }).click();
  await expect(page.getByText(/明天 \d\d:\d\d/)).toBeVisible();
  await expect(page.locator("aside").getByText("熟悉").first()).toBeVisible();
});

test("expired session keeps the local draft and asks to sign in again", async ({ page }) => {
  const email = await createAccount("expiry");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("题干").fill("会话过期时的草稿");
  await page.locator("#answerMd").fill("草稿答案");
  await expect(page.getByText("本机草稿 · 未同步")).toBeVisible();
  await expireSessions(email);
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("登录已过期", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("已同步")).toHaveCount(0);

  await page.getByRole("link", { name: "重新登录" }).click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill("e2e-password-123");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/questions\/new$/);
  await expect(page.getByText("发现这台设备上未提交的草稿")).toBeVisible();
  await page.getByRole("button", { name: "恢复草稿" }).click();
  await expect(page.getByLabel("题干")).toHaveValue("会话过期时的草稿");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("题目已保存")).toBeVisible();
});
