import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, selectValue } from "./fixtures";

test("coding statistics: pass rate, common errors, and every submission with its code", async ({ page }) => {
  const email = await createAccount("coding-insights");
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const [q] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','两数之和',${tx.json({ language: "javascript", starter: "", samples: [{ stdin: "1 2\n", expected: "3\n" }] })},${tx.json([])},'输出和。','无') RETURNING id`,
    owner,
  );
  await login(page, email);
  await go(page, "/insights/coding");
  await expect(page.getByText("这段时间没有提交过编程题")).toBeVisible();

  // Two submissions in practice: wrong, then right.
  await go(page, `/questions/${q.id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await page.waitForURL(/\/practice\//);
  await ready(page);
  const submit = async (code: string, verdict: string) => {
    await page.locator(".cm-content").fill(code);
    await page.getByRole("button", { name: /^(再次)?提交$/ }).click();
    await expect(page.getByRole("region", { name: "提交结果" })).toContainText(verdict, { timeout: 60_000 });
  };
  await submit("console.log(4)", "答案错误");
  await submit("console.log(3)", "通过");
  const history = page.getByRole("region", { name: "提交记录" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history).toContainText(/用时 \d+ 秒/);

  await go(page, "/insights");
  await page.getByRole("link", { name: "通过率、用时与常见错误" }).click();
  await expect(page.getByRole("heading", { name: "编程题统计" })).toBeVisible();
  await ready(page);
  await expect(page.getByText("平均 2 次通过", { exact: true })).toBeVisible();
  const languages = page.getByRole("list", { name: "按语言统计" });
  await expect(languages).toContainText("JavaScript");
  await expect(languages).toContainText("通过 1 / 1 题");
  await page.getByRole("radio", { name: "专题" }).click();
  await expect(page.getByRole("list", { name: "按专题统计" }).getByRole("link", { name: "未分类" })).toBeVisible();

  const recent = page.getByRole("list", { name: "提交记录" });
  await expect(recent.getByRole("listitem")).toHaveCount(2);
  await selectValue(page.getByLabel("判题结果"), "WA");
  await expect(recent.getByRole("listitem")).toHaveCount(1);
  await expect(page).toHaveURL(/verdict=WA/);
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await recent.getByRole("link").click();

  // Every submission of the question, with its code and what changed.
  await expect(page.getByRole("heading", { name: "提交记录", level: 1 })).toBeVisible();
  await ready(page);
  await page.getByRole("button", { name: "第 1 次提交的代码" }).click();
  await expect(page.getByText("console.log(4)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "对比第 1 次与第 2 次提交" }).click();
  await expect(page.getByLabel("第 1 次到第 2 次的代码改动")).toBeVisible();
  await noHorizontalOverflow(page);
});
