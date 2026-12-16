import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, snap, userId } from "./fixtures";

/** Three days ago in the accounts' time zone (Asia/Shanghai). */
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });

test("面试复盘: after the interview day Today asks how it went; the questions asked go into the library, starred", async ({ page }) => {
  const email = await createAccount("retro");
  const id = await userId(email);
  await withAdmin(
    (tx) => tx`
      INSERT INTO study_plans (owner_id, name, target_role, target_date, created_at, updated_at)
      VALUES (${id}, '秋招冲刺', '前端开发', ${daysAgo(3)}, ${tx.now}, ${tx.now})`,
    id,
  );
  await login(page, email);
  const card = page.getByRole("region", { name: "面试复盘" });
  await expect(card).toContainText("「秋招冲刺」面试怎么样？");
  await expect(card).toContainText("3 天前");
  await card.getByRole("group", { name: "面试结果" }).getByRole("button", { name: "等结果" }).click();
  await card.getByLabel("被问到的题").fill("1. Redis 为什么快\n- 手写 LRU\n\nRedis 为什么快");
  await snap(page, "retro-card");
  await card.getByRole("button", { name: "保存复盘，存入 2 道题" }).click();
  await expect(page.getByTestId("retro-done")).toContainText("记下了 2 道面试真题");
  await expect(card.getByRole("button", { name: "现在就过一遍这 2 道" })).toBeVisible();

  // In the library: starred, tagged 面试真题, the answer to be written later.
  await go(page, `/questions?q=${encodeURIComponent("手写 LRU")}`);
  await page.getByText("手写 LRU").first().click();
  await expect(page.getByText("面试真题").first()).toBeVisible();
  await go(page, "/today");
  await expect(page.getByRole("region", { name: "面试复盘" })).toHaveCount(0);
});
