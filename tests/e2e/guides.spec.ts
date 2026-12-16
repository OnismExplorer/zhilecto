import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login, ready } from "./fixtures";

test("desktop: first-run guides one part at a time, rewards the moment they are earned", async ({ page }) => {
  const email = await createAccount("guides", { tours: true });
  await login(page, email);
  await importSampleCsv(page);
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin((tx) => tx`UPDATE profiles SET daily_goal = 1 WHERE owner_id = ${u.id}`, u.id);

  // 今日: the guide for today's page, the desktop's own steps (the sidebar's glass, ⌘K search).
  await go(page, "/today");
  const guide = page.getByRole("dialog").filter({ hasText: "新手指引" });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("heading")).toHaveText("今日之杯");
  await expect(guide).toContainText("侧栏里的小杯子");
  await guide.getByRole("button", { name: "下一步" }).click();
  await expect(guide.getByRole("heading")).toHaveText("今天要做的");
  await page.keyboard.press("ArrowLeft");
  await expect(guide.getByRole("heading")).toHaveText("今日之杯");
  for (const title of ["今天要做的", "从这里开始", "每日目标与连续", "随时搜索"]) {
    await guide.getByRole("button", { name: "下一步" }).click();
    await expect(guide.getByRole("heading")).toHaveText(title);
  }
  await expect(guide).toContainText("⌘K");
  await guide.getByRole("button", { name: "知道了" }).click();

  // Then the calendar's (it is on screen), skipped.
  await expect(guide.getByRole("heading")).toHaveText("拾光日历");
  await guide.getByRole("button", { name: "跳过" }).click();
  await expect(guide).toBeHidden();

  // Seen once, never again (on any device: it is kept with the account).
  await page.reload();
  await ready(page);
  await page.waitForTimeout(1500);
  await expect(guide).toBeHidden();
  const [p] = await withAdmin((tx) => tx<{ toursSeen: string }[]>`SELECT tours_seen FROM profiles WHERE owner_id = ${u.id}`, u.id);
  expect(p.toursSeen.split(",").sort()).toEqual(["calendar", "today"]);

  // The first practice has its own guide (Escape skips it), and another once the answer shows.
  await page.getByRole("button", { name: "开始复习" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
  await expect(guide.getByRole("heading")).toHaveText("练习进度");
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await page.getByRole("button", { name: "查看要点" }).click();
  await expect(guide.getByRole("heading")).toHaveText("诚实自评");
  await expect(guide).toContainText("按 1 / 2 / 3");
  await guide.getByRole("button", { name: "知道了" }).click();

  // Rating the first question reaches the day's goal (1): the reward drops in at once.
  await page.getByRole("button", { name: /熟悉/ }).first().click();
  const reward = page.getByRole("button", { name: /今日目标达成，积分 \+2/ });
  await expect(reward).toBeVisible();
  await reward.click();
  await expect(reward).toBeHidden();

  // The shop's guide, on its first visit; the balance has the reward in it.
  await go(page, "/points");
  await expect(guide.getByRole("heading")).toHaveText("积分");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "积分余额" })).toContainText("2");
  await page.getByRole("button", { name: "积分明细" }).click();
  await expect(page.getByRole("dialog", { name: "积分明细" }).getByText(/完成每日目标/)).toBeVisible();
  await page.keyboard.press("Escape");

  // Asked for again from the settings: today's guide comes back.
  await go(page, "/manage/settings/appearance");
  await page.getByRole("button", { name: "新手指引" }).click();
  await expect(page.getByText("新手指引已重置")).toBeVisible();
  await go(page, "/today");
  await expect(guide.getByRole("heading")).toHaveText("今日之杯");
});
