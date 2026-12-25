import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importTypedCsv, login, ready, reload } from "./fixtures";

test("practice with mixed question types: server grading, automatic rating, previous / next, stopwatch", async ({ page }) => {
  const email = await createAccount("types");
  await login(page, email);
  await importTypedCsv(page);

  await go(page, "/today");
  await ready(page);
  await page.getByRole("button", { name: "开始复习" }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByLabel(/已用时/).first()).toBeVisible();
  // The first new question is the single choice about 304; options are shuffled per attempt.
  await expect(page.getByText("协商缓存命中时，服务器返回的状态码是？")).toBeVisible();
  // Single choice: choosing is answering (no submit button).
  await expect(page.getByText("点选一个选项即提交")).toBeVisible();
  await page.getByRole("radio", { name: /304 Not Modified/ }).click();
  await expect(page.getByText("熟练度已自动记录")).toBeVisible();
  // Revealed options return to the authored order: the letter matches the explanation.
  await expect(page.getByText(/正确答案：B/)).toBeVisible();
  // Rated by the result, no self-rating; the question stays until moving on.
  await expect(page.getByRole("status").filter({ hasText: "按作答结果记为「熟悉」" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^不会/ })).toHaveCount(0);
  await page.getByRole("button", { name: "下一题" }).click();

  // Multiple choice with a missing option: partial credit, not correct, goes to the wrong-answer book.
  await expect(page.getByText("以下哪些响应头属于强缓存？")).toBeVisible();
  await page.getByRole("checkbox", { name: /Cache-Control/ }).click();
  await page.getByRole("button", { name: /提交答案/ }).click();
  await expect(page.getByText(/得分 50%，已收进错题本/)).toBeVisible();
  await expect(page.getByText("正确答案", { exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "按作答结果记为「模糊」" })).toBeVisible();

  // Look back at the first question (read-only), then return.
  await page.getByRole("button", { name: "上一题" }).last().click();
  await expect(page.getByText("回顾 · 第 1 题")).toBeVisible();
  await expect(page.getByText("协商缓存命中时，服务器返回的状态码是？")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "已记为「熟悉」" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /304 Not Modified/ })).toBeDisabled();
  await page.getByRole("button", { name: "回到当前题" }).click();
  await expect(page.getByText("以下哪些响应头属于强缓存？")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("以下哪些响应头属于强缓存？")).toHaveCount(0);

  await go(page, "/wrong");
  await expect(page.getByText("以下哪些响应头属于强缓存？")).toBeVisible();
});

test("free practice: chosen types and count beyond what is due", async ({ page }) => {
  const email = await createAccount("free-practice");
  await login(page, email);
  await importTypedCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("radio", { name: /自由练习/ }).click();
  // 8 objective questions, one of them coding: without it, 10 asked for gives the 7 that exist.
  await page.getByRole("group", { name: "题型" }).getByRole("button", { name: /编程/ }).click();
  await page.getByRole("radio", { name: "10", exact: true }).click();
  await page.getByRole("button", { name: /更多条件/ }).click();
  await page.getByRole("radio", { name: "随机" }).click();
  await page.getByRole("button", { name: /开始练习 · 7 道/ }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByText("1 / 7")).toBeVisible();
});

test("exam: no feedback while answering, server grading on submit, review and retake", async ({ page }) => {
  const email = await createAccount("exam");
  await login(page, email);
  await importTypedCsv(page);

  await go(page, "/exams/new");
  await ready(page);
  await page.getByRole("button", { name: /^选择专题/ }).click();
  await page.getByRole("group", { name: "可选的专题" }).getByRole("button", { name: /^JavaScript/ }).click();
  await page.getByRole("button", { name: "编程题" }).click();
  await expect(page.getByText("本次随机抽取 3 道")).toBeVisible();
  await page.getByRole("button", { name: /开始考试 · 3 道/ }).click();
  await expect(page).toHaveURL(/\/exams\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("timer")).toBeVisible();

  // Paper order: single, multiple, blank. No result is shown before submission.
  await page.getByRole("radio", { name: /1 4 3 2/ }).click();
  await expect(page.getByText("答案已保存")).toBeVisible();
  await expect(page.getByText(/熟练度已自动记录|已收进错题本/)).toHaveCount(0);
  await page.getByRole("button", { name: "下一题" }).click();
  await page.getByRole("checkbox", { name: /queueMicrotask/ }).click();
  await page.getByRole("button", { name: "标记" }).click();
  await page.getByRole("button", { name: "下一题" }).click();
  await page.getByLabel("第 1 空").fill("宏任务");

  // Answers survive a reload.
  await page.waitForTimeout(1200);
  await reload(page);
  await page.getByRole("button", { name: /第 1 题/ }).last().click();
  await expect(page.getByRole("radio", { name: /1 4 3 2/ })).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: "交卷" }).first().click();
  await expect(page.getByText("还有 0 道未作答", { exact: false }).or(page.getByText("全部作答完成，辛苦了"))).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "交卷" }).click();

  await expect(page.getByRole("heading", { name: /JavaScript/ })).toBeVisible();
  await expect(page.getByText("逐题解析")).toBeVisible();
  await expect(page.getByText(/复盘：2 道需要再看/)).toBeVisible();
  // Mastery by topic: the group opens a spotlight with its wrong questions, which lead to the
  // review filtered to wrong answers.
  const board = page.getByRole("region", { name: "专题与标签掌握情况" });
  await board.getByRole("button", { name: /专题「JavaScript」：正确率 \d+%/ }).click();
  const spot = page.getByRole("dialog", { name: "JavaScript" });
  await expect(spot).toContainText("本次答错的题");
  await spot.getByRole("button", { name: /以下哪些属于微任务/ }).click();
  await expect(spot).toHaveCount(0);
  await expect(page.getByRole("radio", { name: /^错题/ })).toHaveAttribute("aria-checked", "true");
  const firstUrl = page.url();
  await page.getByRole("button", { name: "同样范围再考一次" }).click();
  await expect(page).not.toHaveURL(firstUrl);
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByText("第 1 / 3 题")).toBeVisible();
  // Exams leave the review schedule alone but feed the wrong-answer book.
  await go(page, "/wrong");
  await expect(page.getByText("以下哪些属于微任务？")).toBeVisible();
  await expect(page.getByText("事件循环每执行完一个", { exact: false })).toBeVisible();
});

test("exam countdown: last-minute alert and automatic submission when time is up", async ({ page }) => {
  const email = await createAccount("timer");
  await login(page, email);
  await importTypedCsv(page);
  await go(page, "/exams/new");
  await ready(page);
  await page.getByRole("radio", { name: "10 分钟" }).click();
  await page.getByRole("button", { name: /开始考试/ }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  const examId = page.url().split("/").pop()!;
  const [user] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  // Row-level security applies to the admin connection too: act as the account.
  const endsIn = (ms: number) => withAdmin((tx) => tx`UPDATE exams SET deadline_at = ${new Date(Date.now() + ms)} WHERE id = ${examId}`, user.id);
  const warning = page.getByText("还剩 1 分钟，到时将自动交卷");
  // The warning lies over the question: it goes away by itself, while the clock runs on.
  await endsIn(55_000);
  await reload(page);
  await expect(warning).toBeVisible();
  await expect(warning).toHaveCount(0, { timeout: 12_000 });
  await expect(page.getByRole("timer")).toHaveAccessibleName(/^剩余 0:\d\d$/);
  await endsIn(6_000);
  await reload(page);
  await expect(warning).toBeVisible();
  await expect(page.getByText(/时间到自动交卷/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("逐题解析")).toBeVisible();
});

test("knowledge graph: search, drill-down panel and list view", async ({ page }) => {
  const email = await createAccount("graph");
  await login(page, email);
  await importTypedCsv(page);
  await go(page, "/graph");
  await ready(page);
  await expect(page.getByRole("img", { name: /知识图谱：2 个专题、0 个知识点、\d+ 个标签、8 道题目/ })).toBeVisible();
  await page.getByLabel("搜索节点").fill("JavaScript");
  await page.getByRole("option", { name: /JavaScript/ }).or(page.getByRole("listbox").getByRole("button", { name: /JavaScript/ })).first().click();
  const panel = page.getByRole("complementary", { name: /专题：JavaScript/ });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "展开关联" }).click();
  await expect(page.getByRole("navigation", { name: "层级" })).toContainText("JavaScript");
  await expect(panel.getByRole("link", { name: "专题考试" })).toHaveAttribute("href", /\/exams\/new\?topic=/);
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.getByRole("heading", { name: "列表视图" })).toBeVisible();
  await expect(page.getByText("另有 4 道未关联知识点的题目").first()).toBeVisible();
});
