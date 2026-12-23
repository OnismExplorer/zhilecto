import { strToU8, zipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, reload, selectValue } from "./fixtures";

async function addCase(page: Page, kind: "公开样例" | "隐藏用例", stdin: string, expected: string) {
  await page.getByRole("button", { name: "添加用例", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "添加用例" });
  await dialog.getByRole("radio", { name: kind }).click();
  await dialog.locator("#case-in").fill(stdin);
  await dialog.locator("#case-out").fill(expected);
  await dialog.getByRole("button", { name: "保存用例" }).click();
  await expect(dialog).toBeHidden();
}

test("author coding title, markdown starter, samples, limits and hidden cases", async ({ page }) => {
  const email = await createAccount("coding-authoring");
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit reports route prefetches cancelled by a navigation as errors; they are harmless.
    if (!/_rsc=.* due to access control checks/.test(error.message)) errors.push(error.message);
  });
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("两数之和 · Java");
  await page.locator("#prompt").fill("## 题目描述\n读取两个整数，输出它们的和。");
  await page.getByRole("radio", { name: "编程题", exact: true }).click();
  await selectValue(page.getByLabel("默认语言", { exact: true }), "java");
  await selectValue(page.getByLabel("判分模式"), "oi");
  await page.getByLabel("时间限制（毫秒 / 用例）").fill("1500");
  await page.getByLabel("内存限制（MiB）").fill("128");
  await page.locator("#coding-starter").fill("```java\npublic class Main {}\n```");
  await addCase(page, "公开样例", "1 2\n", "3\n");
  await addCase(page, "隐藏用例", "100 200\n", "300\n");
  const cases = page.getByRole("table", { name: "测试用例列表" });
  await expect(cases.getByRole("row")).toHaveCount(3);
  await expect(cases.getByRole("row").nth(1)).toContainText("样例");
  await expect(cases.getByRole("row").nth(2)).toContainText("隐藏");
  await noHorizontalOverflow(page);
  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "两数之和 · Java", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "题目描述", exact: true })).toBeVisible();
  await expect(page.getByText("时间：1500 ms / 用例", { exact: true })).toBeVisible();
  await expect(page.getByText("内存：128 MiB", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "样例 1", exact: true })).toBeVisible();
  await reload(page);
  await expect(page.getByRole("heading", { name: "两数之和 · Java", exact: true })).toBeVisible();
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  // Row-level security applies to the admin connection too: read as the account.
  const [{ title, answerKey, judgeCases }] = await withAdmin((tx) => tx<{ title: string; answerKey: { starter: string }; judgeCases: unknown[] }[]>`SELECT title,answer_key,judge_cases FROM questions WHERE title='两数之和 · Java'`, owner);
  expect(title).toBe("两数之和 · Java"); expect(answerKey.starter).toBe("public class Main {}"); expect(judgeCases).toHaveLength(1);
  await page.getByRole("link", { name: "编辑", exact: true }).click();
  await page.getByRole("button", { name: "编辑用例 1", exact: true }).click();
  await expect(page.locator("#case-in")).toHaveValue("1 2\n");
  await page.getByRole("dialog", { name: "编辑用例 1" }).getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "编辑用例 2", exact: true }).click();
  await expect(page.locator("#case-out")).toHaveValue("300\n");
  await page.getByRole("dialog", { name: "编辑用例 2" }).getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("#coding-starter")).toHaveValue("```java\npublic class Main {}\n```");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#coding-starter").locator("xpath=ancestor::*[.//*[@role='tab']][1]").getByRole("tab", { name: "预览", exact: true }).click();
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test("import test data from a ZIP, generate missing outputs with a reference solution, page the table", async ({ page }) => {
  const email = await createAccount("coding-cases");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("平方");
  await page.locator("#prompt").fill("读取一个整数 n，输出 n 的平方。");
  await page.getByRole("radio", { name: "编程题", exact: true }).click();
  await page.locator("#answerMd").fill("```python\nn = int(input())\nprint(n * n)\n```");

  // 12 inputs; only the first three have outputs (one of them wrong), plus OS metadata.
  const entries: Record<string, Uint8Array> = { "__MACOSX/._1.in": strToU8("x"), "readme.md": strToU8("#") };
  for (let i = 1; i <= 12; i++) entries[`data/${i}.in`] = strToU8(`${i}\n`);
  entries["data/1.out"] = strToU8("1\n");
  entries["data/2.ans"] = strToU8("4\n");
  entries["data/3.out"] = strToU8("10\n");
  await page.getByRole("button", { name: "导入用例", exact: true }).click();
  const importer = page.getByRole("dialog", { name: "导入测试用例" });
  await importer.getByLabel("选择文件").setInputFiles({ name: "cases.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(entries)) });
  await expect(importer.getByRole("status").filter({ hasText: "识别出" })).toContainText("识别出 12 个用例，其中 9 个没有输出文件");
  await expect(importer.getByRole("table", { name: "导入预览" }).getByRole("row")).toHaveCount(9);
  await importer.getByRole("button", { name: "导入 12 个用例" }).click();
  await expect(importer).toBeHidden();

  const cases = page.getByRole("table", { name: "测试用例列表" });
  await expect(page.getByText("样例 0 · 隐藏 12 · 共 12 / 50")).toBeVisible();
  // Ten per page.
  await expect(cases.getByRole("row")).toHaveCount(11);
  await expect(cases.getByText("待生成")).toHaveCount(7);
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(cases.getByRole("row")).toHaveCount(3);

  // The reference answer's Python block is the generator; only the cases without output run first.
  await page.getByRole("button", { name: "用代码生成输出" }).click();
  const generator = page.getByRole("dialog", { name: "用代码生成期望输出" });
  await expect(generator.locator(".cm-content")).toContainText("print(n * n)");
  await generator.getByRole("button", { name: "运行 9 个用例" }).click();
  const results = generator.getByRole("region", { name: "生成结果" });
  await expect(results).toContainText("9 个用例的期望输出将被写入", { timeout: 90_000 });
  // Then every case: the wrong output of case 3 is corrected.
  await generator.getByRole("radio", { name: "全部 12 个" }).click();
  await generator.getByRole("button", { name: "运行 12 个用例" }).click();
  await expect(results).toContainText("10 个用例的期望输出将被写入");
  await expect(results.getByRole("row").nth(3)).toContainText("已变化");
  await generator.getByRole("button", { name: "写入 10 个输出" }).click();
  await expect(generator).toBeHidden();
  await expect(cases.getByText("待生成")).toHaveCount(0);

  // Edit one into a public sample in its dialog.
  await page.getByRole("button", { name: "上一页" }).click();
  await page.getByRole("button", { name: "编辑用例 1", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑用例 1" });
  await editor.getByRole("radio", { name: "公开样例" }).click();
  await editor.getByRole("button", { name: "保存用例" }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByText("样例 1 · 隐藏 11 · 共 12 / 50")).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const [q] = await withAdmin((tx) => tx<{ answerKey: { samples: { stdin: string; expected: string }[] }; judgeCases: { stdin: string; expected: string }[] }[]>`SELECT answer_key, judge_cases FROM questions WHERE title='平方'`, owner);
  expect(q.answerKey.samples).toEqual([{ stdin: "1\n", expected: "1\n" }]);
  expect(q.judgeCases).toHaveLength(11);
  expect(q.judgeCases.map((c) => [c.stdin.trim(), c.expected.trim()])).toEqual(Array.from({ length: 11 }, (_, i) => [`${i + 2}`, `${(i + 2) ** 2}`]));
});

test("draft hidden cases with AI, then compute their outputs with the reference solution", async ({ page }) => {
  const email = await createAccount("coding-ai-cases", { sharedModel: true });
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("AI 平方");
  await page.locator("#prompt").fill("读取一个整数 n（1 ≤ n ≤ 1000），输出 n 的平方。");
  await page.getByRole("radio", { name: "编程题", exact: true }).click();
  await page.locator("#answerMd").fill("```python\nn = int(input())\nprint(n * n)\n```");
  await addCase(page, "公开样例", "3\n", "9\n");

  await page.getByRole("button", { name: "AI 生成用例", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "AI 生成测试用例" });
  await expect(dialog.getByText("发送给 AI：题干、1 个公开样例、参考答案中的 Python 代码。")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "运行参考解答得到" })).toBeChecked();
  await dialog.getByRole("radio", { name: "10 个" }).click();
  await dialog.getByRole("button", { name: "生成 10 个用例" }).click();
  // The model's copy of the public sample is dropped.
  await expect(dialog.getByRole("status")).toContainText("AI 生成了 9 个隐藏用例");
  const preview = dialog.getByRole("table", { name: "生成预览" });
  await expect(preview.getByRole("row").nth(1)).toContainText("边界：最小值");
  await expect(preview.getByText("待生成")).toHaveCount(8);
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog.getByRole("button", { name: "添加 9 个用例并生成输出" }).click();

  const generator = page.getByRole("dialog", { name: "用代码生成期望输出" });
  await expect(generator.getByRole("radio", { name: "缺少输出的 9 个" })).toBeChecked();
  await generator.getByRole("button", { name: "运行 9 个用例" }).click();
  await expect(generator.getByRole("region", { name: "生成结果" })).toContainText("9 个用例的期望输出将被写入", { timeout: 90_000 });
  await generator.getByRole("button", { name: "写入 9 个输出" }).click();
  await expect(generator).toBeHidden();
  const cases = page.getByRole("table", { name: "测试用例列表" });
  await expect(cases.getByRole("row")).toHaveCount(11);
  await expect(cases.getByText("待生成")).toHaveCount(0);

  // AI outputs instead, replacing the hidden cases.
  await page.getByRole("button", { name: "AI 生成用例", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "AI 生成测试用例" });
  await dialog.getByRole("radio", { name: "替换" }).click();
  await dialog.getByRole("radio", { name: "由 AI 给出" }).click();
  await dialog.getByRole("radio", { name: "5 个", exact: true }).click();
  await dialog.getByRole("button", { name: "生成 5 个用例" }).click();
  await expect(dialog.getByRole("status")).toContainText("AI 生成了 4 个隐藏用例");
  await dialog.getByRole("button", { name: "添加 4 个用例", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(cases.getByRole("row")).toHaveCount(6);
  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const [{ judgeCases }] = await withAdmin((tx) => tx<{ judgeCases: { stdin: string; expected: string }[] }[]>`SELECT judge_cases FROM questions WHERE title='AI 平方'`, owner);
  expect(judgeCases).toEqual([2, 4, 5, 6].map((n) => ({ stdin: `${n}\n`, expected: `${n * n}\n` })));
});
