import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login } from "./fixtures";

const shift = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

test("phones: 拾光日历 is a strip of the last days that opens the whole calendar", async ({ page }) => {
  const email = await createAccount("strip");
  await login(page, email);
  await importSampleCsv(page);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin(async (tx) => {
    await tx`UPDATE profiles SET daily_goal = 10 WHERE owner_id = ${u.id}`;
    for (const [day, count] of [[shift(today, -2), 4], [shift(today, -1), 22]] as const)
      await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u.id}, ${day}, ${count}) ON CONFLICT (owner_id, day) DO UPDATE SET count = ${count}`;
  }, u.id);
  await go(page, "/today");
  const strip = page.getByRole("button", { name: /^拾光日历：本月拾得/ });
  await expect(strip).toBeVisible();
  // The month grid is not on the page itself (it would make the page long).
  await expect(page.getByRole("grid")).toBeHidden();
  await expect(strip).toContainText("今天还空着，学一点就会发芽。");

  // A tap on a legend entry shows how to get there; a tap elsewhere closes it.
  await page.getByRole("button", { name: "开花", exact: true }).tap();
  await expect(page.getByRole("tooltip")).toContainText("20 次");
  await page.getByRole("heading", { level: 1 }).tap();
  await expect(page.getByRole("tooltip")).toBeHidden();

  await strip.tap();
  const dialog = page.getByRole("dialog", { name: "拾光日历" });
  await expect(dialog.getByRole("grid")).toBeVisible();
  await expect(dialog.getByRole("gridcell", { name: /学习 22 次，开花/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // The page stays free of sideways scrolling.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
