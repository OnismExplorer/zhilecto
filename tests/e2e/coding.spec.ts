import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready, selectValue } from "./fixtures";

// No judge service in the e2e environment: answers in JavaScript / TypeScript / Python are
// judged in the browser (Web Worker; Python on the bundled Pyodide).
// 1 public sample + 4 hidden cases: practice judges the first 60 % (3), an exam all 5.
const HIDDEN = [
  { stdin: "10 20\n", expected: "30\n" },
  { stdin: "3 4\n", expected: "7\n" },
  { stdin: "5 5\n", expected: "10\n" },
  { stdin: "0 0\n", expected: "0\n" },
];
const REFERENCE = "参考：a + b\n\n```python\na, b = map(int, input().split())\nprint(a + b)\n```";

async function codingQuestion(email: string) {
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const [q] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','两数之和',${tx.json({ language: "python", starter: "", mode: "oi", samples: [{ stdin: "1 2\n", expected: "3\n" }] })},
        ${tx.json(HIDDEN)},'读取两个整数，输出它们的和。',${REFERENCE}) RETURNING id`,
    owner,
  );
  return q.id;
}

async function practise(page: Page, questionId: string) {
  await go(page, `/questions/${questionId}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
  await expect(page.locator(".cm-content")).toBeVisible();
}

async function typeCode(page: Page, code: string) {
  await page.locator(".cm-content").fill(code);
}

test("coding practice: samples show where the output differs, 60 % of the cases judged, the stuck case opens, rated by the result", async ({ page }) => {
  const email = await createAccount("coding");
  const id = await codingQuestion(email);
  await login(page, email);
  await practise(page, id);

  // The question's language is the default; the template reads standard input.
  await expect(page.getByLabel("编程语言")).toHaveAttribute("data-value", "python");
  await expect(page.locator(".cm-content")).toContainText("sys.stdin.read()");
  await expect(page.getByText("在浏览器中评测")).toBeVisible();
  // Syntax highlighting and completion.
  await expect(page.locator(".cm-line span").first()).toBeVisible();
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\npri");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("print");
  await page.keyboard.press("Escape");

  await typeCode(page, "print(1)");
  await page.getByRole("button", { name: "运行样例" }).click();
  const samples = page.getByRole("region", { name: "样例运行结果" });
  await expect(samples).toContainText("答案错误", { timeout: 60_000 });
  // Expected and actual output side by side, the differing part marked.
  await expect(samples.getByLabel("期望输出")).toContainText("3");
  await expect(samples.getByLabel("实际输出").locator("mark")).toHaveText("1");
  await expect(samples.getByTestId("diff-hint")).toHaveText("从第 1 行开始不同");

  await page.getByRole("button", { name: "提交", exact: true }).click();
  const result = page.getByRole("region", { name: "提交结果" });
  await expect(result).toContainText("答案错误 · 0 / 3");
  await expect(result).toContainText("练习评测前 60% 的用例（3 / 5）");
  await expect(page.getByRole("region", { name: "提交记录" })).toContainText("#1");

  // Passes the sample, stuck on the first hidden case: it opens like a sample, with its difference.
  await typeCode(page, "print(3)");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(result).toContainText("答案错误 · 1 / 3");
  await expect(result.getByRole("button", { name: /测试用例 1/ })).toHaveAttribute("aria-expanded", "true");
  await expect(result.getByLabel("期望输出")).toContainText("30");
  await expect(result.getByLabel("实际输出")).toContainText("3");
  await expect(result.getByRole("button", { name: /测试用例 2/ })).not.toHaveAttribute("aria-expanded", "true");

  // 自定义输入: runs the answer and the reference solution from the explanation, and compares.
  await page.getByRole("button", { name: "自定义输入" }).click();
  const custom = page.getByRole("region", { name: "自定义输入" });
  await custom.getByRole("textbox").fill("40 2");
  await custom.getByRole("button", { name: "运行", exact: true }).click();
  await expect(custom).toContainText("与参考解的结果不同", { timeout: 60_000 });
  await expect(custom.getByLabel("参考解")).toContainText("42");

  await typeCode(page, "a, b = map(int, input().split())\nprint(a + b)");
  await custom.getByRole("button", { name: "运行", exact: true }).click();
  await expect(custom).toContainText("与参考解的结果一致", { timeout: 60_000 });
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(result).toContainText("通过 · 3 / 3");
  // Accepted after failed submissions: 模糊, no self-rating asked.
  await expect(page.getByText("第 3 次提交通过 · 已记为「模糊」")).toBeVisible();
  await expect(page.getByRole("button", { name: /熟悉/ })).toHaveCount(0);
  await page.getByRole("button", { name: "查看本次结果" }).click();
  await expect(page.getByRole("heading", { name: "这一组完成了" })).toBeVisible();

  const rows = await withAdmin(
    (tx) => tx<{ verdict: string; judgedBy: string }[]>`SELECT verdict, judged_by FROM code_submissions WHERE question_id=${id} ORDER BY created_at`,
    (await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`))[0].id,
  );
  expect(rows.map((r) => r.verdict)).toEqual(["WA", "WA", "AC"]);
  expect(rows[0].judgedBy).toBe("browser");
});

test("coding practice: any language; JavaScript passes first time; Java falls back to self-rating", async ({ page }) => {
  const email = await createAccount("coding-lang");
  const id = await codingQuestion(email);
  await login(page, email);
  await practise(page, id);

  await selectValue(page.getByLabel("编程语言"), "javascript");
  await expect(page.locator(".cm-content")).toContainText("readFileSync");
  await typeCode(page, 'const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(" ").map(Number);\nconsole.log(a + b);');
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText("第 1 次提交通过 · 已记为「熟悉」")).toBeVisible();
  await page.getByRole("button", { name: "查看本次结果" }).click();

  // Another round: Java cannot run in the browser, so the answer is compared with the reference.
  await practise(page, id);
  await selectValue(page.getByLabel("编程语言"), "java");
  await expect(page.locator(".cm-content")).toContainText("public class Main");
  await expect(page.getByText("Java 需要判题服务才能自动评测")).toBeVisible();
  await page.getByRole("button", { name: "提交代码，查看参考" }).click();
  await expect(page.getByText("参考：a + b")).toBeVisible();
  await page.getByRole("button", { name: /熟悉/ }).click();
  await expect(page.getByRole("heading", { name: "这一组完成了" })).toBeVisible();
});

test("coding in an exam: samples run during it; on submitting, every case is judged in the browser and only a failed sample is shown", async ({ page }) => {
  const email = await createAccount("coding-exam");
  await codingQuestion(email);
  await login(page, email);
  await go(page, "/exams/new");
  await ready(page);
  const coding = page.getByRole("button", { name: "编程题" });
  if ((await coding.getAttribute("aria-pressed")) !== "true") await coding.click();
  await page.getByRole("button", { name: /开始考试 · 1 道/ }).click();
  await expect(page).toHaveURL(/\/exams\/[0-9a-f-]{36}$/);
  await expect(page.locator(".cm-content")).toBeVisible();
  await selectValue(page.getByLabel("编程语言"), "javascript");
  await page.locator(".cm-content").fill('const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(" ").map(Number);\nconsole.log(a + b);');
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(page.getByRole("region", { name: "样例运行结果" })).toContainText("通过 1 / 1");
  // Hidden tests are not run (or sent) during an exam.
  await expect(page.getByText("测试用例")).toHaveCount(0);

  // Right on the sample and two hidden cases, wrong on the others: 3 / 5, no case shown.
  await page.locator(".cm-content").fill('const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(" ").map(Number);\nconsole.log(a + b < 10 ? a + b : 0);');
  await page.getByRole("button", { name: "交卷" }).first().click();
  await page.getByRole("dialog", { name: "确认交卷？" }).getByRole("button", { name: "交卷" }).click();
  await expect(page.getByText("判题：答案错误 · 通过 3 / 5")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("浏览器评测全部用例")).toBeVisible();
  await expect(page.getByRole("region", { name: "未通过的样例" })).toHaveCount(0);
});

test("coding in an exam: an answer that fails a public sample shows that sample with its difference", async ({ page }) => {
  const email = await createAccount("coding-exam-sample");
  await codingQuestion(email);
  await login(page, email);
  await go(page, "/exams/new");
  await ready(page);
  const coding = page.getByRole("button", { name: "编程题" });
  if ((await coding.getAttribute("aria-pressed")) !== "true") await coding.click();
  await page.getByRole("button", { name: /开始考试 · 1 道/ }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await selectValue(page.getByLabel("编程语言"), "javascript");
  await page.locator(".cm-content").fill("console.log(0);");
  await page.getByRole("button", { name: "交卷" }).first().click();
  await page.getByRole("dialog", { name: "确认交卷？" }).getByRole("button", { name: "交卷" }).click();
  await expect(page.getByText("判题：答案错误 · 通过 1 / 5")).toBeVisible({ timeout: 60_000 });
  const failed = page.getByRole("region", { name: "未通过的样例" });
  await expect(failed.getByLabel("期望输出")).toContainText("3");
  await expect(failed.getByLabel("实际输出").locator("mark")).toHaveText("0");
  // Hidden cases stay hidden on the result page too.
  await expect(page.getByText("10 20")).toHaveCount(0);
});
