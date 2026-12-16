import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, login, reload, selectValue } from "./fixtures";

test("mock interview: record a voice answer, answer in text, finish, replay and self-rate", async ({ page, context }) => {
  await context.grantPermissions(["microphone"]);
  await login(page, await createAccount("interview"));
  await importSampleCsv(page);
  await go(page, "/interview");
  await selectValue(page.getByLabel("题数"), "3");
  await page.getByRole("button", { name: "开始模拟面试" }).click();
  await expect(page.getByText("第 1 / 3 题")).toBeVisible();

  await page.getByRole("button", { name: "开始录音" }).click();
  await expect(page.getByRole("button", { name: /停止录音/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /停止录音/ }).click();
  await expect(page.getByText(/已录制/)).toBeVisible();
  await page.getByLabel(/文字稿/).fill("先说结论，再讲原理。");
  await page.getByRole("button", { name: "提交，下一题" }).click();

  await expect(page.getByText("第 2 / 3 题")).toBeVisible();
  await page.getByLabel(/文字稿/).fill("第二题的文字回答");
  await page.getByRole("button", { name: "提交，下一题" }).click();
  await expect(page.getByText("第 3 / 3 题")).toBeVisible();
  await page.getByRole("button", { name: "跳过" }).click();

  await page.getByRole("button", { name: "结束并回放" }).click();
  await expect(page.getByRole("heading", { name: "回放与自评" })).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(1);
  const src = await page.locator("audio").getAttribute("src");
  const audio = await page.request.get(src!, { headers: { Range: "bytes=0-99" } });
  expect(audio.status()).toBe(206);
  expect(audio.headers()["content-type"]).toMatch(/^audio\//);
  await expect(page.getByText("先说结论，再讲原理。")).toBeVisible();

  await page.getByRole("button", { name: /模糊/ }).first().click();
  await expect(page.getByText("已计入这道题的复习安排")).toBeVisible();
  await reload(page);
  await expect(page.getByText("已计入这道题的复习安排")).toHaveCount(1);
});
