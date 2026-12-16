import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, setDisplayName, snap, userId } from "./fixtures";
import { challengeBank, challengeUrl, removeChallengeBank, takeChallenge } from "./challenge-support";

/** Looks the page over at 390 px, then at 320 px (screenshots for review, and no sideways scroll). */
async function bothWidths(page: import("@playwright/test").Page, name: string) {
  await noHorizontalOverflow(page);
  await snap(page, name);
  await page.setViewportSize({ width: 320, height: 720 });
  await noHorizontalOverflow(page);
  await snap(page, name);
  await page.setViewportSize({ width: 390, height: 844 });
}

test("phones: 学习小组, 每周挑战 and 面试复盘 fit the screen", async ({ page }) => {
  const bankId = await challengeBank(await createAccount("mobile-challenge-admin", { admin: true }));
  try {
    const email = await createAccount("mobile-new-pages");
    await setDisplayName(email, "一位名字比较长的同学");
    const id = await userId(email);
    const yesterday = new Date(Date.now() - 86400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
    await withAdmin((tx) => tx`INSERT INTO study_plans (owner_id, name, target_date, created_at, updated_at) VALUES (${id}, '字节跳动前端二面', ${yesterday}, ${tx.now}, ${tx.now})`, id);
    await login(page, email);

    await expect(page.getByRole("region", { name: "面试复盘" })).toContainText("昨天");
    await bothWidths(page, "m-today-retro");

    await go(page, "/groups");
    await ready(page);
    await bothWidths(page, "m-groups-empty");
    await page.getByLabel("小组名称").fill("一个名字有点长的秋招互助学习小队");
    await page.getByRole("button", { name: "创建小组" }).click();
    await expect(page).toHaveURL(/\/groups\/[0-9a-f-]{36}$/);
    await expect(page.getByLabel("邀请链接", { exact: true })).toBeVisible();
    await bothWidths(page, "m-group");

    await go(page, challengeUrl);
    await expect(page.getByRole("button", { name: "开始挑战" })).toBeVisible();
    await bothWidths(page, "m-challenge-open");
    await takeChallenge(page);
    await bothWidths(page, "m-challenge-exam-result");
    await go(page, challengeUrl);
    await expect(page.getByTestId("challenge-score")).toHaveText("5");
    await bothWidths(page, "m-challenge-done");
  } finally {
    await removeChallengeBank(bankId);
  }
});
