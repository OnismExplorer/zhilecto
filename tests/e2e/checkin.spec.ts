import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login } from "./fixtures";

const shift = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const monthTitle = (key: string) => `${Number(key.slice(0, 4))}年${Number(key.slice(5, 7))}月`;

test("拾光日历 grows a plant per day and walks back through the months", async ({ page }) => {
  const email = await createAccount("checkin");
  await login(page, email);
  await importSampleCsv(page);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  const lastMonth = shift(`${today.slice(0, 7)}-01`, -1);
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin(async (tx) => {
    await tx`UPDATE profiles SET daily_goal = 10 WHERE owner_id = ${u.id}`;
    // Last month: a sprout, a grown day and a flower, the last three days in a row.
    for (const [day, count] of [[shift(lastMonth, -2), 3], [shift(lastMonth, -1), 10], [lastMonth, 25]] as const)
      await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u.id}, ${day}, ${count}) ON CONFLICT (owner_id, day) DO UPDATE SET count = ${count}`;
  }, u.id);
  await go(page, "/today");
  const calendar = page.locator("section", { has: page.getByRole("heading", { name: "拾光日历" }) });
  await expect(calendar.getByRole("heading", { name: monthTitle(today) })).toBeVisible();
  const todayCell = calendar.locator('[role=gridcell][aria-current="date"]');
  await expect(todayCell).toHaveAttribute("aria-label", /今天还没学习，目标 10 次/);
  await expect(calendar).toContainText("今天还空着，学一点就会发芽。");
  await expect(calendar.getByRole("button", { name: "下个月" })).toBeDisabled();

  // Back to last month (read on demand), then the keyboard walks its days.
  await calendar.getByRole("button", { name: "上个月" }).click();
  await expect(calendar.getByRole("heading", { name: monthTitle(lastMonth) })).toBeVisible();
  await expect(calendar.getByRole("gridcell", { name: /学习 25 次，开花/ })).toBeVisible();
  await expect(calendar.getByRole("gridcell", { name: /学习 10 次，达标/ })).toBeVisible();
  await expect(calendar.getByRole("gridcell", { name: /学习 3 次，发芽/ })).toBeVisible();
  await expect(calendar.getByRole("definition").nth(0)).toHaveText(/^3\s*天$/);
  await expect(calendar.getByRole("definition").nth(2)).toHaveText(/^3\s*天$/);
  await calendar.locator('[role=gridcell][tabindex="0"]').focus();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("tooltip")).toBeVisible();

  await calendar.getByRole("button", { name: "本月" }).click();
  await expect(calendar.getByRole("heading", { name: monthTitle(today) })).toBeVisible();

  // The legend explains each plant with this account's goal (10): hover, then move into the card.
  await calendar.getByRole("button", { name: "开花" }).hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "开花" });
  await expect(tip).toContainText("当天学到每日目标的两倍（20 次）以上。");
  await expect(tip.getByRole("listitem").filter({ hasText: "发芽" })).toContainText("1–9 次");
  await tip.getByRole("link", { name: "调整每日目标" }).hover();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  // Keyboard focus shows it at once.
  await calendar.getByRole("button", { name: "发芽" }).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tooltip").filter({ hasText: "当天学了，但还没到每日目标（10 次）。" })).toBeVisible();
});

test("学习回顾 opens this month when only this month has study, and steps back to last month", async ({ page }) => {
  const email = await createAccount("recap-new");
  await login(page, email);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  const thisMonth = today.slice(0, 7);
  const lastMonth = shift(`${thisMonth}-01`, -1).slice(0, 7);
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin(async (tx) => {
    await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u.id}, ${today}, 6) ON CONFLICT (owner_id, day) DO UPDATE SET count = 6`;
  }, u.id);
  await go(page, "/recap");
  await expect(page).toHaveURL(new RegExp(`/recap/${thisMonth}$`));
  await expect(page.getByText("还没有学习记录")).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "切换月份" });
  await expect(nav.getByRole("link", { name: /^下一个月/ })).toHaveCount(0);
  await nav.getByRole("link", { name: /^上一个月/ }).click();
  await expect(page).toHaveURL(new RegExp(`/recap/${lastMonth}$`));
  await expect(page.getByRole("heading", { name: /还没有学习记录/ })).toBeVisible();
  await page.getByRole("navigation", { name: "切换月份" }).getByRole("link", { name: /^下一个月/ }).click();
  await expect(page).toHaveURL(new RegExp(`/recap/${thisMonth}$`));
});
