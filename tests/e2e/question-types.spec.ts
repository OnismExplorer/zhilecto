import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

async function ownerOf(email: string) {
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  return id;
}

async function insert(owner: string, q: { type: string; title: string; prompt: string; answerKey: unknown; options?: unknown; judgeCases?: unknown; answerMd?: string }) {
  const [row] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,options,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},${q.type},${q.title},${q.options ? tx.json(q.options) : null},${tx.json(q.answerKey)},${tx.json(q.judgeCases ?? [])},${q.prompt},${q.answerMd ?? "略"}) RETURNING id`,
    owner,
  );
  return row.id;
}

async function practise(page: Page, id: string) {
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
}

test("函数模式: only the function is written; calls return values, logs stay apart; AI hints and a review", async ({ page }) => {
  const email = await createAccount("fn-mode", { sharedModel: true });
  const owner = await ownerOf(email);
  const id = await insert(owner, {
    type: "coding",
    title: "两数之和（函数）",
    prompt: "实现 twoSum(nums, target)，返回两个下标。",
    answerKey: { language: "javascript", style: "function", mode: "acm", starter: "function twoSum(nums, target) {\n\n}\n", samples: [{ stdin: "twoSum([2, 7, 11, 15], 9)", expected: "[0, 1]" }] },
    judgeCases: [
      { stdin: "twoSum([3, 2, 4], 6)", expected: "[1, 2]" },
      { stdin: "twoSum([3, 3], 6)", expected: "[0, 1]" },
    ],
  });
  await login(page, email);
  await practise(page, id);
  await expect(page.getByText("函数模式：只需实现函数")).toBeVisible();
  await expect(page.getByText("调用", { exact: true })).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("function twoSum");
  // Only languages that can be called as functions.
  await page.getByLabel("编程语言").click();
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("Escape");

  // AI hints, one level at a time.
  const hints = page.getByRole("region", { name: "AI 提示" });
  await hints.getByRole("button", { name: /给我一点提示/ }).click();
  await expect(hints).toContainText("第 1 级提示");
  await hints.getByRole("button", { name: /再给一点提示（2 \/ 3）/ }).click();
  await expect(hints).toContainText("第 2 级提示");

  await page.locator(".cm-content").fill("function twoSum(nums, target) {\n  console.log('n =', nums.length);\n  return [1, 0];\n}");
  await page.getByRole("button", { name: "运行样例" }).click();
  const samples = page.getByRole("region", { name: "样例运行结果" });
  await expect(samples).toContainText("答案错误", { timeout: 60_000 });
  // Spaces inside the marked difference are drawn as ·.
  await expect(samples.getByLabel("期望返回值")).toContainText("[0,·1]");
  await expect(samples.getByLabel("实际返回值")).toContainText("[1,0]");
  await expect(samples).toContainText("n = 4");

  await page.locator(".cm-content").fill("function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];\n    seen.set(nums[i], i);\n  }\n}");
  await page.getByRole("button", { name: "自定义输入" }).click();
  const custom = page.getByRole("region", { name: "自定义输入" });
  await custom.getByRole("textbox").fill("twoSum([1, 5, 9], 14)");
  await custom.getByRole("button", { name: "运行", exact: true }).click();
  await expect(custom.getByRole("status", { name: "运行结果" })).toContainText("[1,2]");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  // 3 cases → practice judges the first one (60 %, rounded down); a hint was used: 模糊.
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText("通过 · 1 / 1");
  await expect(page.getByText("第 1 次提交通过 · 已记为「模糊」")).toBeVisible();
  const review = page.getByRole("region", { name: "AI 代码点评" });
  await review.getByRole("button", { name: "点评这份代码" }).click();
  await expect(review).toContainText("时间 O(1)");
  await expect(review).toContainText("输入带有多余空格或换行时");
});

test("SQL 题: queries run on an in-memory SQLite in the browser, rows in any order", async ({ page }) => {
  const email = await createAccount("sql-mode");
  const owner = await ownerOf(email);
  const setup = "CREATE TABLE users(id INTEGER, name TEXT, age INTEGER);\nINSERT INTO users VALUES (1, 'Ann', 31), (2, 'Bob', 17), (3, 'Cy', 45);";
  const id = await insert(owner, {
    type: "coding",
    title: "成年用户",
    prompt: "查出所有 age >= 18 的用户的 name。",
    answerKey: { language: "sql", style: "sql", mode: "acm", starter: "", samples: [{ stdin: setup, expected: "Ann\nCy\n" }] },
    judgeCases: [{ stdin: "CREATE TABLE users(id INTEGER, name TEXT, age INTEGER);\nINSERT INTO users VALUES (1, 'Di', 18);", expected: "Di\n" }],
  });
  await login(page, email);
  await practise(page, id);
  await expect(page.getByText("在浏览器的 SQLite 沙箱中评测（与网站数据库隔离）")).toBeVisible();
  await expect(page.getByText("建表与数据", { exact: true })).toBeVisible();
  await page.locator(".cm-content").fill("SELECT name FROM users WHERE age > 18");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(page.getByRole("region", { name: "样例运行结果" })).toContainText("通过 1 / 1", { timeout: 60_000 });
  // The hidden case has an 18-year-old: > is wrong, >= is right. Rows in any order count.
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText("通过 · 1 / 1");
  await page.getByRole("button", { name: "再次提交" }).waitFor();
  // A query that touches the site's own tables finds nothing there.
  await page.getByRole("button", { name: "自定义输入" }).click();
  const custom = page.getByRole("region", { name: "自定义输入" });
  await custom.getByRole("textbox").fill("CREATE TABLE t(x);");
  await page.locator(".cm-content").fill("SELECT count(*) FROM questions");
  await custom.getByRole("button", { name: "运行", exact: true }).click();
  await expect(custom).toContainText("no such table: questions");
  await page.locator(".cm-content").fill("SELECT name FROM users WHERE age >= 18 ORDER BY age DESC");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(page.getByRole("region", { name: "样例运行结果" })).toContainText("通过 1 / 1", { timeout: 60_000 });
});

test("排序题 and 代码输出题: arrange with the keyboard, predict an output, see where it differs", async ({ page }) => {
  const email = await createAccount("new-types");
  const owner = await ownerOf(email);
  const ordering = await insert(owner, {
    type: "ordering",
    title: "TCP 三次握手",
    prompt: "按顺序排列 TCP 三次握手的报文。",
    options: [{ id: "a", md: "客户端发送 SYN" }, { id: "b", md: "服务端回复 SYN+ACK" }, { id: "c", md: "客户端回复 ACK" }],
    answerKey: { order: ["a", "b", "c"] },
  });
  await login(page, email);
  await practise(page, ordering);
  const list = page.getByRole("list", { name: "排序" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  // Alt + ↑ moves the focused item up (focus follows it): bring the last step to the top first.
  for (const name of [/客户端回复 ACK/, /服务端回复 SYN\+ACK/, /客户端发送 SYN/]) {
    // Focused again before each press: the last move puts focus back on its item a frame later.
    const item = list.getByRole("listitem", { name });
    await expect(async () => {
      await item.focus();
      await page.keyboard.press("Alt+ArrowUp");
      await expect(item).toHaveAttribute("aria-label", /^第 1 位/, { timeout: 500 });
    }).toPass();
  }
  await expect(list.getByRole("listitem").first()).toContainText("客户端发送 SYN");
  await expect(list.getByRole("listitem").nth(1)).toContainText("服务端回复 SYN+ACK");
  await page.getByRole("button", { name: "提交答案" }).click();
  await expect(list.getByText("位置正确")).toHaveCount(3);
  await page.getByRole("button", { name: "查看本次结果" }).click();

  const output = await insert(owner, {
    type: "output",
    title: "事件循环",
    prompt: "下面的代码输出什么？",
    answerKey: { language: "javascript", code: "console.log(1);\nsetTimeout(() => console.log(3));\nPromise.resolve().then(() => console.log(2));", expected: "1\n2\n3\n" },
  });
  await practise(page, output);
  await expect(page.getByLabel("代码", { exact: true })).toContainText("Promise.resolve()");
  await page.getByLabel("这段代码的输出").fill("1\n3\n2");
  await page.getByRole("button", { name: "提交答案" }).click();
  await expect(page.getByTestId("diff-hint")).toHaveText("从第 2 行开始不同");
  await expect(page.getByLabel("真实输出")).toContainText("2");
});

test("背题模式: answers are shown at once, and each question is only rated", async ({ page }) => {
  const email = await createAccount("recite");
  const owner = await ownerOf(email);
  await insert(owner, { type: "judge", title: "", prompt: "const 声明的对象不能修改属性。", answerKey: { correct: false } });
  await login(page, email);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("radio", { name: /自由练习/ }).click();
  await page.getByRole("button", { name: "背题模式" }).click();
  await expect(page.getByText("直接显示题目和答案")).toBeVisible();
  await page.getByRole("button", { name: /开始背题 · 1 道/ }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByText("背题", { exact: true })).toBeVisible();
  await expect(page.getByText("答案：错误")).toBeVisible();
  await expect(page.getByText("看完答案，这道题你记得多少？")).toBeVisible();
  await ready(page);
  await page.keyboard.press("3");
  await expect(page.getByRole("heading", { name: "这一组完成了" })).toBeVisible();
});

test("authoring a 代码输出题: running the code fills in its real output", async ({ page }) => {
  await login(page, await createAccount("output-author"));
  await go(page, "/questions/new");
  await ready(page);
  await page.getByRole("radio", { name: "代码输出题" }).click();
  await page.locator("#prompt").fill("下面的代码输出什么？");
  await page.locator("#output-code .cm-content").fill("for (const x of [1, 2]) console.log(x * 10);");
  await page.getByRole("button", { name: "运行得出输出" }).click();
  await expect(page.getByLabel("真实输出")).toHaveValue("10\n20\n", { timeout: 30_000 });
});
