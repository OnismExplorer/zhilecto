import { expect, test, type Page } from "@playwright/test";
import { createAccount, go, importTypedCsv, login, ready } from "./fixtures";

/** A one-finger horizontal swipe through the DevTools protocol (Chromium). */
async function swipe(page: Page, fromX: number, toX: number, y = 260) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fromX, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: fromX + ((toX - fromX) * i) / 8, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("practice on a phone: swipe left for the next question once answered, right to look back", async ({ page }) => {
  await login(page, await createAccount("swipe"));
  await importTypedCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("button", { name: /开始复习/ }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByText(/^1 \/ \d$/)).toBeVisible();

  // Not answered yet: a swipe goes nowhere.
  await swipe(page, 320, 60);
  await expect(page.getByText(/^1 \/ \d$/)).toBeVisible();

  await page.getByRole("radio", { name: /304 Not Modified/ }).click();
  await expect(page.getByText("熟练度已自动记录")).toBeVisible();
  await swipe(page, 320, 60);
  await expect(page.getByText(/^2 \/ \d$/)).toBeVisible();

  await swipe(page, 60, 320);
  await expect(page.getByText("回顾 · 第 1 题")).toBeVisible();
  await swipe(page, 320, 60);
  await expect(page.getByText("回顾 · 第 1 题")).toHaveCount(0);
  await expect(page.getByText(/^2 \/ \d$/)).toBeVisible();
});
