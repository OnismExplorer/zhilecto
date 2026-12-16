import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login, ready, reload } from "./fixtures";

/** An official bank owned by an administrator (made directly: the bank UI is covered elsewhere). */
async function officialBank(adminEmail: string) {
  return withAdmin(async (tx) => {
    const [admin] = await tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${adminEmail}`;
    const [b] = await tx<{ id: string }[]>`
      INSERT INTO banks (owner_id, name, description, official, category, created_at, updated_at)
      VALUES (${admin.id}, '前端基础', '官方', true, '前端', ${tx.now}, ${tx.now}) RETURNING id`;
    await tx`INSERT INTO bank_members (bank_id, user_id, role, joined_at) VALUES (${b.id}, ${admin.id}, 'owner', ${tx.now})`;
    return b.id;
  });
}

test("contribute to the official bank, get approved, earn points and spend them in the shop", async ({ page, browser }) => {
  const adminEmail = await createAccount("reviewer", { admin: true });
  const bankId = await officialBank(adminEmail);
  // An official bank changes what every new account sees on 今日 (first-run setup): remove it afterwards.
  try {
    const author = await createAccount("author");
    await login(page, author);
    await importSampleCsv(page);
    // Twenty questions imported at once share a timestamp: find this one by searching.
    await go(page, `/questions?q=${encodeURIComponent("强缓存与协商缓存")}`);
    await page.getByText("强缓存与协商缓存有什么区别？").first().click();
    await ready(page);
    await page.getByRole("button", { name: "投稿到官方题库" }).click();
    await page.getByLabel("给审核者的话（可选）").fill("面试常考");
    await page.getByRole("button", { name: "提交投稿" }).click();
    await expect(page.getByText("已提交，等待审核")).toBeVisible();
    await go(page, "/contributions");
    await expect(page.getByText("待审核")).toBeVisible();

    // The administrator reviews it in another browser.
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await login(admin, adminEmail);
    await go(admin, "/manage");
    await admin.getByRole("link", { name: /投稿审核 · 1 条待审/ }).click();
    await expect(admin.getByText("投稿人说：面试常考")).toBeVisible();
    await admin.getByRole("button", { name: "收录到题库" }).click();
    await expect(admin.getByText("没有待审核的投稿")).toBeVisible();
    await ctx.close();

    await go(page, "/contributions");
    await expect(page.getByText("已收录")).toBeVisible();
    await expect(page.getByText("+30 积分")).toBeVisible();
    await go(page, "/points");
    // 30 for the contribution, and the achievements it unlocked: they settle once a page is up, so
    // the balance is read after that has happened.
    await page.waitForTimeout(2500);
    await reload(page);
    const balanceRegion = page.getByRole("region", { name: "积分余额" });
    await expect(balanceRegion).toContainText(/\d/);
    const balance = Number((await balanceRegion.textContent())!.match(/\d+/)![0]);
    expect(balance).toBeGreaterThanOrEqual(30);
    expect(balance).toBeLessThan(60);
    // The ledger is read only when its dialog opens.
    await expect(page.getByText("第一次投稿被收录")).toHaveCount(0);
    await page.getByRole("button", { name: "积分明细" }).click();
    const history = page.getByRole("dialog", { name: "积分明细" });
    await expect(history.getByText("第一次投稿被收录")).toBeVisible();
    await expect(history.getByRole("group", { name: "全部合计" })).toContainText(`结余+${balance}`);
    // Spending only: nothing yet.
    await history.getByRole("radio", { name: "支出" }).click();
    await expect(history.getByText("这段时间没有支出记录。")).toBeVisible();
    await history.getByRole("radio", { name: "全部" }).click();
    await expect(history.getByText("第一次投稿被收录")).toBeVisible();
    await history.getByRole("button", { name: "关闭" }).first().click();
    await expect(history).toBeHidden();
    // 60 for a theme is too much yet, but it can be tried on; a rest card (30) can be bought.
    const theme = page.getByRole("listitem").filter({ hasText: "暮色卡片" });
    await expect(theme.getByRole("button", { name: `还差 ${60 - balance}` })).toBeDisabled();
    await theme.getByRole("button", { name: "预览「暮色卡片」" }).click();
    const preview = page.getByRole("dialog", { name: "预览「暮色卡片」" });
    await expect(preview.getByRole("img")).toHaveCount(2);
    await expect(preview.getByText("换上后")).toBeVisible();
    await expect(preview.getByRole("button", { name: `还差 ${60 - balance}` })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    const rest = page.getByRole("listitem").filter({ hasText: "休息卡" });
    const had = Number((await rest.getByText(/现有 \d+ 张/).textContent())?.match(/\d+/)?.[0]);
    await rest.getByRole("button", { name: "兑换 30" }).click();
    await expect(page.getByText("已兑换「休息卡」")).toBeVisible();
    await expect(balanceRegion).toContainText(String(balance - 30));
    await expect(rest).toContainText(`现有 ${had + 1} 张`);
    // Bought outfits are worn for real; only those not yet bought can be previewed.
    await expect(theme.getByRole("button", { name: "预览「暮色卡片」" })).toBeVisible();
  } finally {
    await withAdmin((tx) => tx`DELETE FROM banks WHERE id = ${bankId}`);
  }
});
