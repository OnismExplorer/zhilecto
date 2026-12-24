import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, fillCode, go, login, noHorizontalOverflow, ready, userId } from "./fixtures";

/** Largest sum of a non-empty run of numbers; the wrong one forgets that all may be negative. */
const RIGHT = `const t = require("fs").readFileSync(0, "utf8").trim().split("\\n");
let best = -Infinity, sum = 0;
for (const x of t[1].split(" ").map(Number)) { sum = Math.max(x, sum + x); best = Math.max(best, sum); }
console.log(best);`;
const WRONG = RIGHT.replace("-Infinity", "0");

test("make cases from random data, and find the input a wrong solution fails on", async ({ page }) => {
  const email = await createAccount("random-cases");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.getByLabel("标题（可选）", { exact: true }).fill("最大子段和");
  await page.locator("#prompt").fill("第一行是 n，第二行是 n 个整数，输出最大的非空连续子段和。");
  await page.locator("#answerMd").fill(`\`\`\`js\n${RIGHT}\n\`\`\``);
  await page.getByRole("radio", { name: "编程题", exact: true }).click();

  await page.getByRole("button", { name: "随机数据与对拍" }).click();
  const dialog = page.getByRole("dialog", { name: "随机数据与对拍" });
  await fillCode(dialog.locator('.cm-content[aria-label="数据生成器代码"]'), 'const seed = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log(2);\nconsole.log(seed % 20, seed % 3);');
  await dialog.getByRole("button", { name: "生成", exact: true }).click();
  const made = dialog.getByRole("region", { name: "生成的数据" });
  await expect(made).toContainText("得到 50 组新数据", { timeout: 30_000 });
  await expect(made.getByRole("row").nth(2)).toContainText("2 2");
  await dialog.getByRole("button", { name: "添加 50 个隐藏用例" }).click();
  await expect(page.getByText("样例 0 · 隐藏 50 · 共 50 / 1000")).toBeVisible();

  // 对拍: numbers below zero show the difference; the input goes into the hidden cases.
  await page.getByRole("button", { name: "随机数据与对拍" }).click();
  await dialog.getByRole("radio", { name: "对拍", exact: true }).click();
  await expect(dialog.locator('.cm-content[aria-label="数据生成器代码"]')).toContainText("seed % 20");
  await fillCode(dialog.locator('.cm-content[aria-label="数据生成器代码"]'), 'const seed = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log(2);\nconsole.log(8 - seed, -seed);');
  await dialog.getByRole("radio", { name: "被测程序" }).click();
  await fillCode(dialog.locator('.cm-content[aria-label="被测程序代码"]'), WRONG);
  await dialog.getByRole("button", { name: "开始对拍" }).click();
  const found = dialog.getByRole("region", { name: "对拍结果" });
  await expect(found).toContainText("找到一组结果不同的数据", { timeout: 30_000 });
  await expect(found).toContainText("种子 9");
  await expect(found.getByLabel("被测程序")).toHaveText("0");
  await found.getByRole("button", { name: "加入隐藏用例" }).click();
  await expect(found.getByRole("button", { name: "已在用例中" })).toBeDisabled();
  await fillCode(dialog.locator('.cm-content[aria-label="被测程序代码"]'), RIGHT);
  await dialog.getByRole("button", { name: "开始对拍" }).click();
  await expect(dialog.getByText("200 组不同的数据，两份程序的结果都一致。")).toBeVisible({ timeout: 60_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog.getByRole("button", { name: "关闭", exact: true }).last().click();
  await page.getByRole("button", { name: "保存题目", exact: true }).click();
  await expect(page.getByText("题目已保存", { exact: true })).toBeVisible();
  const [{ judgeCases }] = await withAdmin((tx) => tx<{ judgeCases: { stdin: string; expected: string }[] }[]>`SELECT judge_cases FROM questions WHERE title='最大子段和'`, await userId(email));
  expect(judgeCases).toHaveLength(51);
  expect(judgeCases[50]).toEqual({ stdin: "2\n-1 -9\n", expected: "-1\n" });

  // In practice: the answer in the editor against the reference solution, whose code stays hidden.
  await page.getByRole("button", { name: "练这道题" }).click();
  await page.waitForURL(/\/practice\//);
  await ready(page);
  await page.getByLabel("代码", { exact: false }).locator("visible=true").first().waitFor();
  await fillCode(page.locator(".cm-content").first(), WRONG);
  await page.getByRole("button", { name: "对拍", exact: true }).click();
  const panel = page.getByRole("region", { name: "对拍", exact: true });
  await panel.getByRole("radio", { name: "对照程序" }).click();
  await expect(panel).toContainText("用这道题的参考解对照，不显示它的代码。");
  await panel.getByRole("button", { name: "开始对拍" }).click();
  await expect(panel.getByRole("region", { name: "对拍结果" })).toContainText("找到一组结果不同的数据", { timeout: 30_000 });
  await noHorizontalOverflow(page);
  await panel.getByRole("button", { name: "用这组数据调试" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("region", { name: "自定义输入" }).getByRole("textbox")).toHaveValue(/^\d+\n-?\d+/);
  // A solution of one's own to compare with is kept for the next visit.
  await page.getByRole("button", { name: "对拍", exact: true }).click();
  await panel.getByRole("radio", { name: "对照程序" }).click();
  await panel.getByRole("radio", { name: "自己写一份" }).click();
  await fillCode(panel.locator('.cm-content[aria-label="对照程序代码"]'), RIGHT);
  await page.reload();
  await ready(page);
  await page.getByRole("button", { name: "对拍", exact: true }).click();
  await panel.getByRole("radio", { name: "对照程序" }).click();
  await expect(panel.locator('.cm-content[aria-label="对照程序代码"]')).toContainText("Infinity");
});

test.describe("while the editor loads", () => {
  // Otherwise the service worker answers for the script, unseen by page.route.
  test.use({ serviceWorkers: "block" });
  test("typing before the code editor has loaded goes on in it", async ({ page }) => {
    await login(page, await createAccount("editor-late"));
    // Holds back the editor's own script until the plain field has been typed in.
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/_next/static/**/*.js", async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes("cm-content")) await gate;
      await route.fulfill({ response });
    });
    await go(page, "/questions/new");
    await ready(page);
    await page.getByRole("radio", { name: "编程题", exact: true }).click();
    await page.getByRole("button", { name: "随机数据与对拍" }).click();
    const area = page.locator('textarea[aria-label="数据生成器代码"]');
    await area.fill("ab");
    await area.press("ArrowLeft");
    release();
    const editor = page.locator('.cm-content[aria-label="数据生成器代码"]');
    await expect(editor).toBeFocused();
    await page.keyboard.type("X");
    await expect(editor).toHaveText("aXb");
  });
});
