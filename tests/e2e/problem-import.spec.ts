import { strToU8, zipSync } from "fflate";
import { expect, test } from "@playwright/test";
import { createAccount, go, login, noHorizontalOverflow, ready } from "./fixtures";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const files = (o: Record<string, string | Uint8Array>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : new Uint8Array(v)]));

const HYDRO = {
  "P1/problem.yaml": "pid: P1\ntitle: 求和\ntag: [入门]\ndifficulty: 2\n",
  "P1/problem_zh.md": "给定 $n$（$1 \\le n \\le 10^5$）。\n\n![图](file://pic.png)\n\n```input1\n1 2\n```\n\n```output1\n3\n```\n",
  "P1/additional_file/pic.png": PNG,
  "P1/testdata/config.yaml": "time: 1s\nmemory: 256m\n",
  "P1/testdata/1.in": "3 4\n", "P1/testdata/1.out": "7\n", "P1/testdata/std.py": "print(sum(map(int, input().split())))\n",
  "P2/problem.yaml": "pid: P2\ntitle: 猜数\n", "P2/problem.md": "交互", "P2/testdata/config.yaml": "type: interactive\n",
};
const POLYGON = {
  "problem.xml": `<?xml version="1.0"?><problem short-name="diff"><names><name language="english" value="Difference"/></names><statements><statement language="english" path="statements/english/problem.tex" type="application/x-tex"/></statements><judging><testset name="tests"><time-limit>2000</time-limit><memory-limit>268435456</memory-limit><input-path-pattern>tests/%02d</input-path-pattern><answer-path-pattern>tests/%02d.a</answer-path-pattern><tests><test method="manual" sample="true"/><test method="manual"/></tests></testset></judging><assets><checker name="check.cpp"/><solutions><solution tag="main"><source path="solutions/a.py" type="python.3"/></solution></solutions></assets></problem>`,
  "statements/english/problem-properties.json": JSON.stringify({ name: "Difference", legend: "Print $a - b$.", input: "Two integers.", output: "One integer.", notes: "" }),
  "tests/01": "5 3\n", "tests/01.a": "2\n", "tests/02": "1 9\n", "tests/02.a": "-8\n", "solutions/a.py": "a, b = map(int, input().split())\nprint(a - b)\n",
};

test("import problems of Hydro and Polygon packages, and again without doubling them", async ({ page }) => {
  await login(page, await createAccount("problem-import"));
  await go(page, "/manage/import");
  await page.getByRole("link", { name: "编程题题目包" }).click();
  await ready(page);
  const choose = async () =>
    page.locator('input[type="file"]').setInputFiles([
      { name: "hydro.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files(HYDRO))) },
      { name: "diff.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files(POLYGON))) },
    ]);
  await choose();
  const preview = page.getByRole("region", { name: "题目预览" });
  await expect(preview.getByRole("listitem").filter({ hasText: "求和" })).toContainText("样例 1 · 隐藏 1");
  await expect(preview.getByText("交互题不支持，不能导入")).toBeVisible();
  await expect(preview.getByText(/原题用自己的判题程序（check\.cpp）/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel("专题（可选）").fill("竞赛");
  await expect(page.getByText("将导入 2 道题")).toBeVisible();
  await page.getByRole("button", { name: "确认导入" }).click();
  await expect(page.getByText("题目包导入完成")).toBeVisible();
  await expect(page.getByText("新增 2 道 · 更新 0 道")).toBeVisible();

  await page.getByRole("list", { name: "导入结果" }).getByRole("link", { name: "求和" }).click();
  await expect(page.getByRole("heading", { name: "求和", exact: true })).toBeVisible();
  await expect(page.locator(".prose-question p").first()).toContainText("给定");
  await expect(page.locator(".prose-question .katex annotation").nth(1)).toHaveText("1 \\le n \\le 10^5");
  const image = page.getByRole("img", { name: "图", exact: true });
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  await expect(page.getByText("时间：1000 ms / 用例", { exact: true })).toBeVisible();

  // The imported tests judge an answer.
  await page.getByRole("button", { name: "练这道题" }).click();
  await page.waitForURL(/\/practice\//);
  await ready(page);
  await page.locator(".cm-content").first().fill("print(sum(map(int, input().split())))");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText("通过", { timeout: 60_000 });

  // Once more: known problems are skipped unless asked otherwise.
  await go(page, "/manage/import?type=problems");
  await ready(page);
  await choose();
  await expect(preview.getByText("这道题已经导入过")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "确认导入" })).toBeDisabled();
});
