import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, fillCode, go, login, noHorizontalOverflow, ready, selectValue, userId } from "./fixtures";

/** Function questions with a declared signature, and SQL questions for PostgreSQL (in the browser) and MySQL (judge service only). */
async function addCase(page: Page, kind: "公开样例" | "隐藏用例", stdin: string, expected: string) {
  await page.getByRole("button", { name: "添加用例", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "添加用例" });
  await dialog.getByRole("radio", { name: kind }).click();
  await dialog.locator("#case-in").fill(stdin);
  await dialog.locator("#case-out").fill(expected);
  return dialog;
}

test("author a signature: starters for six languages, cases checked against the types, practised in Python", async ({ page }) => {
  const email = await createAccount("signature");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("反转链表");
  await page.locator("#prompt").fill("反转一个单链表。");
  await page.getByRole("radio", { name: "编程题", exact: true }).click();
  await selectValue(page.getByLabel("作答方式", { exact: true }), "function");
  const signature = page.getByRole("region", { name: "函数签名" });
  await signature.getByRole("switch").click();
  await signature.getByLabel("函数名").fill("reverseList");
  await signature.getByLabel("参数 1 的名字").fill("head");
  await selectValue(signature.getByLabel("参数 1 的类型"), "ListNode");
  await selectValue(signature.getByLabel("返回类型"), "ListNode");
  // Every language has its starter, and the default language can now be a compiled one.
  for (const [name, text] of [["Java", "public ListNode reverseList(ListNode head)"], ["C++", "ListNode* reverseList(ListNode* head)"], ["Go", "func reverseList(head *ListNode) *ListNode"]]) {
    await signature.getByRole("radio", { name, exact: true }).click();
    await expect(signature).toContainText(text);
  }
  await signature.getByRole("button", { name: "添加参数" }).click();
  await signature.getByLabel("参数 2 的名字").fill("head");
  await expect(signature.getByText("自动生成的初始代码")).toHaveCount(0);
  await signature.getByRole("button", { name: "删除参数 2" }).click();
  await expect(signature.getByText("自动生成的初始代码")).toBeVisible();
  await selectValue(page.getByLabel("默认语言", { exact: true }), "java");

  // A case that does not fit the types is refused where it is written.
  const dialog = await addCase(page, "公开样例", "reverseList(3)", "[1]");
  await expect(dialog).toContainText("head");
  await expect(dialog.getByRole("button", { name: "保存用例" })).toBeDisabled();
  await dialog.locator("#case-in").fill("reverseList([1, 2, 3])");
  await dialog.locator("#case-out").fill("[3, 2, 1]");
  await dialog.getByRole("button", { name: "保存用例" }).click();
  await expect(dialog).toBeHidden();
  const hidden = await addCase(page, "隐藏用例", "reverseList([])", "[]");
  await hidden.getByRole("button", { name: "保存用例" }).click();
  await expect(hidden).toBeHidden();
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  // On a phone the name, the type and the button share a row without covering each other.
  const [name, type, remove] = await Promise.all([signature.getByLabel("参数 1 的名字"), signature.getByLabel("参数 1 的类型"), signature.getByRole("button", { name: "删除参数 1" })].map((l) => l.boundingBox()));
  expect(name!.x + name!.width).toBeLessThan(type!.x);
  expect(type!.x + type!.width).toBeLessThan(remove!.x);
  expect(type!.width).toBeGreaterThan(130);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();

  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  const editor = page.locator(".cm-content");
  await expect(editor).toContainText("class Solution");
  await selectValue(page.getByLabel("编程语言"), "python");
  await expect(editor).toContainText("def reverseList(head: Optional[ListNode]) -> Optional[ListNode]:");
  await fillCode(editor, "class Solution:\n    def reverseList(self, head):\n        prev = None\n        while head:\n            head.next, prev, head = prev, head, head.next\n        return prev");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(page.getByRole("region", { name: "样例运行结果" })).toContainText("通过 1 / 1", { timeout: 60_000 });
  // A mistake is shown at the learner's own line.
  await fillCode(editor, "def reverseList(head):\n    return head.previous");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(page.getByRole("region", { name: "样例运行结果" })).toContainText(/previous[\s\S]*第 2 行|line 2[\s\S]*previous/);
});

test("PostgreSQL runs in the browser: its own functions, each case on a fresh database, errors with their line", async ({ page }) => {
  const email = await createAccount("postgres");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("部门最高薪");
  await page.locator("#prompt").fill("查询每个部门工资最高的员工。");
  await page.getByRole("radio", { name: "编程题", exact: true }).click();
  await selectValue(page.getByLabel("作答方式", { exact: true }), "sql");
  await page.getByRole("radiogroup", { name: "数据库" }).getByRole("radio", { name: /PostgreSQL/ }).click();
  const setup = "CREATE TABLE emp (id int, dept text, pay numeric(8,2));\nINSERT INTO emp VALUES (1, 'A', 10), (2, 'A', 20.5), (3, 'B', 7);";
  for (const [kind, stdin, expected] of [["公开样例", setup, "A\t2\t20.50\nB\t3\t7.00\n"], ["隐藏用例", setup.replace("(3, 'B', 7)", "(3, 'C', NULL)"), "A\t2\t20.50\nC\t3\tNULL\n"]] as const) {
    const dialog = await addCase(page, kind, stdin, expected);
    await dialog.getByRole("button", { name: "保存用例" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page.getByText(/PostgreSQL 查询/)).toBeVisible();
  const editor = page.locator(".cm-content");
  const samples = page.getByRole("region", { name: "样例运行结果" });
  await fillCode(editor, "SELECT dept, id, pay\nFROM employees");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(samples).toContainText('relation "employees" does not exist', { timeout: 60_000 });
  await expect(samples).toContainText("第 2 行");
  // Even an answer that commits leaves nothing for the next case.
  await fillCode(editor, "SELECT DISTINCT ON (dept) dept, id, pay::numeric(8,2) FROM emp ORDER BY dept, pay DESC NULLS LAST;\nCOMMIT;");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText(/通过/, { timeout: 60_000 });
  await expect(page.getByRole("region", { name: "提交结果" })).not.toContainText("错误");
});

test("MySQL questions wait for a judge service that has it: without one the answer is self-rated", async ({ page }) => {
  const email = await createAccount("mysql");
  const owner = await userId(email);
  const [q] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','MySQL 题',${tx.json({ language: "sql", starter: "", style: "sql", sqlDialect: "mysql", samples: [{ stdin: "CREATE TABLE t (x INT);", expected: "" }] })},${tx.json([])},'查询 t 表。','略') RETURNING id`,
    owner,
  );
  await login(page, email);
  await go(page, `/questions/${q.id}`);
  await ready(page);
  await expect(page.getByText(/MySQL 查询/)).toBeVisible();
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.getByRole("button", { name: "运行样例" })).toHaveCount(0);
  await expect(page.getByText(/MySQL[^。]*判题服务/).first()).toBeVisible();
});
