import { expect, test } from "@playwright/test";
import { createAccount, go, login, noHorizontalOverflow, ready, snap } from "./fixtures";

test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

test("tablets have the narrow sidebar instead of the phone's bars", async ({ page, browserName }) => {
  // WebKit takes a scrollbar that needs room (never on a tablet) off the width that media queries see.
  const bar = browserName === "webkit" ? 20 : 0;
  await login(page, await createAccount("tablet"));
  await ready(page);
  const nav = page.getByRole("navigation", { name: "主导航" });
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole("link", { name: "错题本", exact: true })).toBeVisible();
  await expect(page.locator("[data-tabbar]")).toBeHidden();
  const rail = (await page.locator("aside").first().boundingBox())!;
  expect(rail.width).toBeLessThan(90);

  await nav.getByRole("link", { name: "题库", exact: true }).click();
  await expect(page).toHaveURL(/\/questions$/);
  await expect(nav.locator("[aria-current=page]")).toHaveText("题库");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // The page starts beside the rail and nothing runs off the screen, from the narrowest tablet up.
  for (const [width, height] of [[768, 1024], [820, 1180], [1023, 700]]) {
    await page.setViewportSize({ width: Math.min(width + bar, 1023), height });
    for (const path of ["/today", "/questions", "/knowledge", "/manage", "/manage/duplicates", "/me"]) {
      await go(page, path);
      await noHorizontalOverflow(page);
      const main = await page.getByRole("main").getByRole("heading").first().boundingBox();
      expect(main!.x).toBeGreaterThan(rail.width);
    }
    await snap(page, `tablet-me-${width}`);
  }
  // Logging out is at the end of 我的.
  await expect(page.getByRole("main").getByRole("button", { name: "退出登录" })).toBeVisible();

  // One step narrower it is a phone, one wider the full sidebar.
  await page.setViewportSize({ width: 767, height: 1024 });
  await expect(page.locator("[data-tabbar]")).toBeVisible();
  await expect(page.locator("aside").first()).toBeHidden();
  await page.setViewportSize({ width: 1024 + bar, height: 768 });
  await expect(page.locator("[data-tabbar]")).toBeHidden();
  expect((await page.locator("aside").first().boundingBox())!.width).toBe(240);
});
