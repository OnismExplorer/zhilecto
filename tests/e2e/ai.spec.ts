import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, login, ready, selectValue } from "./fixtures";

test("AI assistant: split notes into drafts, edit, confirm into the library; follow-ups stay drafts", async ({ page }) => {
  await login(page, await createAccount("ai", { sharedModel: true }));
  await go(page, "/manage/ai");
  await ready(page); // edit only after hydration (slower engines)
  await page.getByLabel("材料").fill("一面：问了 HTTP 缓存，强缓存和协商缓存的区别；又问了 TCP 三次握手为什么不是两次。");
  await page.getByRole("button", { name: "生成题目草稿" }).click();
  await expect(page.getByText("拆题已生成 2 条")).toBeVisible();
  // Nothing is in the library before confirmation.
  await go(page, "/questions");
  await expect(page.getByText("还没有题目")).toBeVisible();

  await go(page, "/manage/ai");
  await ready(page); // edit only after hydration (slower engines)
  await page.getByLabel("题干").first().fill("HTTP 强缓存与协商缓存的区别（已修改）");
  await page.getByRole("checkbox", { name: "第 2 题" }).uncheck();
  await page.getByRole("button", { name: "加入题库（1 道）" }).click();
  await expect(page.getByText("没有待确认的草稿")).toBeVisible();
  await go(page, "/questions");
  await expect(page.getByText("HTTP 强缓存与协商缓存的区别（已修改）")).toBeVisible();
  await expect(page.getByText("TCP 为什么需要三次握手？")).toHaveCount(0);

  await page.getByText("HTTP 强缓存与协商缓存的区别（已修改）").click();
  await page.getByRole("button", { name: "AI 追问" }).click();
  await expect(page).toHaveURL(/\/manage\/ai#draft-/);
  await expect(page.getByText(/追问：HTTP 强缓存/)).toBeVisible();
  await page.getByRole("button", { name: "丢弃" }).click();
  await expect(page.getByText("没有待确认的草稿")).toBeVisible();
});

test("AI grading of an open answer: score out of 100 and a suggested rating; the user still decides", async ({ page }) => {
  await login(page, await createAccount("ai-grade", { sharedModel: true }));
  await importSampleCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("button", { name: "开始复习" }).click();
  await page.getByRole("button", { name: /先默写一遍|写下我的回答/ }).click();
  await page.getByPlaceholder("先自己想一想，或口述后记下关键词…").fill("强缓存不发请求，协商缓存要问服务器。");
  await page.getByRole("button", { name: "查看要点" }).click();
  await page.getByRole("button", { name: "AI 评测我的回答" }).click();
  await expect(page.getByText("72", { exact: true })).toBeVisible();
  await expect(page.getByText("AI 评分 · 建议自评「模糊」")).toBeVisible();
  await expect(page.getByText("协商缓存命中返回 304")).toBeVisible();
  await expect(page.getByRole("button", { name: /模糊/ })).toContainText("建议");
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByText("2 / ", { exact: false })).toBeVisible();
});

test("AI interviewer: follows up on an answer, sums the question up, and the replay keeps both", async ({ page }) => {
  await login(page, await createAccount("ai-interview", { sharedModel: true }));
  await importSampleCsv(page);
  await go(page, "/interview");
  await ready(page);
  await page.getByRole("radio", { name: "文字" }).click();
  await selectValue(page.getByLabel("题数"), "3");
  await expect(page.getByRole("checkbox", { name: /AI 面试官追问/ })).toBeChecked();
  await page.getByRole("button", { name: "开始模拟面试" }).click();
  await expect(page.getByText("第 1 / 3 题")).toBeVisible();

  await page.getByLabel("我的回答").fill("强缓存不发请求，协商缓存要问服务器。");
  await page.getByRole("button", { name: "提交，下一题" }).click();
  await expect(page.getByText("结论清楚，原理还可以展开。")).toBeVisible();
  await expect(page.getByText("如果响应同时带有 ETag 和 Last-Modified，服务器优先用哪个校验？", { exact: true })).toBeVisible();
  await page.getByLabel("回答追问").fill("优先 ETag，它比修改时间更精确。");
  await page.getByRole("button", { name: "回答追问" }).click();
  await expect(page.getByRole("region", { name: "本题表现" })).toBeVisible();
  await expect(page.getByText("没有提到 304 Not Modified")).toBeVisible();
  await page.getByRole("button", { name: "下一题" }).click();

  await expect(page.getByText("第 2 / 3 题")).toBeVisible();
  await page.getByRole("button", { name: "跳过" }).click();
  await expect(page.getByText("第 3 / 3 题")).toBeVisible();
  await page.getByRole("button", { name: "跳过" }).click();
  await page.getByRole("button", { name: "结束并回放" }).click();
  await expect(page.getByRole("heading", { name: "回放与自评" })).toBeVisible();
  await expect(page.getByText(/追问 1：如果响应同时带有 ETag/)).toBeVisible();
  await expect(page.getByText("优先 ETag，它比修改时间更精确。")).toBeVisible();
  await expect(page.getByText("建议", { exact: true })).toBeVisible();
});
