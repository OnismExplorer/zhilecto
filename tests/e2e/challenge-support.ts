import { expect, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { go } from "./fixtures";

/** Its own 方向, so the week's five questions are exactly these (whatever other official banks exist). */
export const CHALLENGE_TRACK = "挑战测试";
export const challengeUrl = `/challenge?track=${encodeURIComponent(CHALLENGE_TRACK)}`;

const OPTIONS = [
  { id: "a", md: "甲" },
  { id: "b", md: "乙" },
];

/**
 * An official bank with five single-choice questions (乙 is always right), made directly: the bank
 * UI is covered elsewhere. Official banks change every new account's first run, and the week's
 * challenge is site-wide: {@link removeChallengeBank} afterwards.
 */
export async function challengeBank(adminEmail: string) {
  return withAdmin(async (tx) => {
    const [admin] = await tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${adminEmail}`;
    const [b] = await tx<{ id: string }[]>`
      INSERT INTO banks (owner_id, name, description, official, category, created_at, updated_at)
      VALUES (${admin.id}, '每周挑战题', '', true, ${CHALLENGE_TRACK}, ${tx.now}, ${tx.now}) RETURNING id`;
    await tx`INSERT INTO bank_members (bank_id, user_id, role, joined_at) VALUES (${b.id}, ${admin.id}, 'owner', ${tx.now})`;
    for (let i = 1; i <= 5; i++)
      await tx`
        INSERT INTO bank_questions (bank_id, type, prompt, options, answer_key, answer_md, topic_name, tag_names, created_by, updated_by, created_at, updated_at)
        VALUES (${b.id}, 'single', ${`挑战第 ${i} 题：选乙`}, ${tx.json(OPTIONS)}, ${tx.json({ correct: "b" })}, '乙', '挑战', ${tx.json([])}, ${admin.id}, ${admin.id}, ${tx.now}, ${tx.now})`;
    return b.id;
  });
}

export async function removeChallengeBank(bankId: string) {
  await withAdmin(async (tx) => {
    await tx`DELETE FROM challenge_entries`;
    await tx`DELETE FROM weekly_challenges`;
    await tx`DELETE FROM banks WHERE id = ${bankId}`;
  });
}

/** Starts this week's challenge in the test track, answers all five with 乙 and hands it in. */
export async function takeChallenge(page: Page) {
  await go(page, challengeUrl);
  await page.getByRole("button", { name: "开始挑战" }).click();
  await expect(page).toHaveURL(/\/exams\/[0-9a-f-]{36}$/);
  for (let i = 0; i < 5; i++) {
    const right = page.getByRole("radio", { name: /乙/ });
    await right.click();
    await expect(right).toHaveAttribute("aria-checked", "true");
    if (i < 4) await page.getByRole("button", { name: "下一题" }).click();
  }
  await page.getByRole("button", { name: "交卷" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "交卷" }).click();
  await expect(page.getByRole("link", { name: "回到每周挑战，看本周对比" })).toBeVisible();
}
