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
  const titles = ["今天要做的", "从这里开始", "每日目标与连续", "随时搜索"];
  for (const title of titles) {
    await guide.getByRole("button", { name: "下一步" }).click();
    await expect(guide.getByRole("heading")).toHaveText(title);
    await inside();
  }
  await expect(guide).toContainText("5 / 5");
  await guide.getByRole("button", { name: "知道了" }).click();
  // The calendar's waits until it is scrolled to (it is below the fold on a phone).
  await page.waitForTimeout(1200);
  await expect(guide).toBeHidden();
  await page.locator('[data-tour="calendar"]').scrollIntoViewIfNeeded();
  await expect(guide.getByRole("heading")).toHaveText("拾光日历");
  await inside();
  await guide.getByRole("button", { name: "跳过" }).click();
  await expect(guide).toBeHidden();
  await noHorizontalOverflow(page);
});
