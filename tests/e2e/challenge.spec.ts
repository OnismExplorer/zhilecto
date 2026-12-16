import { expect, test } from "@playwright/test";
import { createAccount, go, login, noHorizontalOverflow, snap } from "./fixtures";
import { challengeBank, challengeUrl, removeChallengeBank, takeChallenge } from "./challenge-support";

test("每周挑战: same five questions for everyone, a result against yourself first, the others only once enough take part", async ({ page }) => {
  const bankId = await challengeBank(await createAccount("challenge-admin", { admin: true }));
  try {
    await login(page, await createAccount("challenger"));
    await go(page, challengeUrl);
    await expect(page.getByRole("region", { name: "本周挑战" })).toContainText("5 道 · 15 分钟");
    await expect(page.getByRole("button", { name: "开始挑战" })).toBeVisible();
    await snap(page, "challenge-open");

    await takeChallenge(page);
    await go(page, challengeUrl);
    await expect(page.getByTestId("challenge-score")).toHaveText("5");
    await expect(page.getByText("这是你在这个方向的第一次挑战")).toBeVisible();
    // One participant and no earlier results: no comparison with others yet.
    await expect(page.getByTestId("challenge-ahead")).toContainText("本周参与的人还少（1 人）");
    await expect(page.getByRole("img", { name: /第 1 题对/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "分享结果" })).toBeVisible();
    await noHorizontalOverflow(page);
    await snap(page, "challenge-done");

    // Answered once a week: no second start.
    await expect(page.getByRole("button", { name: "开始挑战" })).toHaveCount(0);
  } finally {
    await removeChallengeBank(bankId);
  }
});
