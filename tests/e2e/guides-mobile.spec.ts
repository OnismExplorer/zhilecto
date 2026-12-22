import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, login, noHorizontalOverflow } from "./fixtures";

test("phones: the guide shows the phone's own steps, its card across the screen, never off it", async ({ page }) => {
  const email = await createAccount("guides-m", { tours: true });
  await login(page, email);
  await importSampleCsv(page);
  await go(page, "/today");
  const guide = page.getByRole("dialog").filter({ hasText: "新手指引" });
  await expect(guide.getByRole("heading")).toHaveText("今日之杯");
  await expect(guide).toContainText("长按它可以速览今天");
  const vw = page.viewportSize()!.width;
  const vh = page.viewportSize()!.height;
  const inside = async () => {
    const b = (await guide.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vw);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(vh);
  };
  // The glass is at the bottom: the card sits above it.
  await inside();
  const glass = (await page.locator('[data-tour="today-glass"]').boundingBox())!;
  expect((await guide.boundingBox())!.y + (await guide.boundingBox())!.height).toBeLessThanOrEqual(glass.y + 4);
  const titles = ["今天要做的", "从这里开始"];
  for (const title of titles) {
    await guide.getByRole("button", { name: "下一步" }).click();
    await expect(guide.getByRole("heading")).toHaveText(title);
    await inside();
  }
  await expect(guide).toContainText("3 / 3");
  await guide.getByRole("button", { name: "知道了" }).click();
  // The calendar's waits for another visit, and then until it is scrolled to (below the fold on a phone).
  await page.locator('[data-tour="calendar"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await expect(guide).toBeHidden();
  // Next visit: one guide (the dock's or the calendar's), never two in a row.
  await page.reload();
  await page.waitForTimeout(3000);
  if ((await guide.isVisible()) && (await guide.getByRole("heading").textContent()) === "快捷工具") {
    await guide.getByRole("button", { name: "知道了" }).click();
    await page.reload();
    await page.waitForTimeout(1500);
  }
  await page.locator('[data-tour="calendar"]').scrollIntoViewIfNeeded();
  await expect(guide.getByRole("heading")).toHaveText("拾光日历");
  await inside();
  await guide.getByRole("button", { name: "跳过" }).click();
  await expect(guide).toBeHidden();
  await noHorizontalOverflow(page);
});

test("phones: writing a question is not interrupted by the tool dock's guide", async ({ page }) => {
  const email = await createAccount("guides-dock", { tours: true });
  await login(page, email);
  await go(page, "/questions/new");
  await page.getByLabel("题干").fill("先写题，不被打断");
  await page.waitForTimeout(2500);
  await expect(page.getByRole("dialog").filter({ hasText: "新手指引" })).toHaveCount(0);
});
