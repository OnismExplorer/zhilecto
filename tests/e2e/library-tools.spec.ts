import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { withUser } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, userId } from "./fixtures";

async function seedQuestions(email: string, prompts: { prompt: string; answerMd?: string }[]) {
  const ownerId = await userId(email);
  return withUser(ownerId, async (tx) => {
    const rows = prompts.map((p) => ({ id: randomUUID(), ownerId, type: "essay", prompt: p.prompt, answerMd: p.answerMd ?? "参考答案" }));
    await tx`INSERT INTO questions ${tx.values(rows)}`;
    return rows.map((r) => r.id);
  });
}

for (const [name, viewport] of [["desktop", { width: 1280, height: 860 }], ["phone", { width: 390, height: 780 }]] as const) {
  test(`${name}: knowledge can be tagged, starred and deleted several at once`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const email = await createAccount(`kb-bulk-${name}`);
    const id = await userId(email);
    await withUser(id, async (tx) => {
      await tx`INSERT INTO knowledge_items ${tx.values(["死锁", "线程池", "索引"].map((title) => ({ id: randomUUID(), ownerId: id, title, summary: `${title}的总结`, bodyMd: "正文" })))}`;
    });
    await login(page, email);
    await go(page, "/knowledge");
    await ready(page);
    const cards = page.getByRole("main").getByRole("listitem");
    await expect(cards).toHaveCount(3);
    await page.getByRole("checkbox", { name: "选择：死锁" }).check();
    await page.getByRole("checkbox", { name: "选择：索引" }).check();
    await noHorizontalOverflow(page);
    await page.getByRole("button", { name: /更多/ }).click();
    await page.getByRole("menuitem", { name: "收藏", exact: true }).click();
    await expect(page.getByText("已收藏 2 条")).toBeVisible();
    await expect(page.getByRole("img", { name: "已收藏" }).or(page.locator("[aria-label=已收藏]"))).toHaveCount(2);

    await page.getByRole("checkbox", { name: /选择本页 3 条/ }).check();
    await page.getByRole("button", { name: /更多/ }).click();
    await page.getByRole("menuitem", { name: /删除/ }).click();
    await expect(page.getByText("知识库还是空的")).toBeVisible();
    await page.getByRole("button", { name: "撤销" }).click();
    await expect(cards).toHaveCount(3);
  });

  test(`${name}: duplicate questions are found, compared and merged`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const email = await createAccount(`dups-${name}`);
    const [first] = await seedQuestions(email, [
      { prompt: "什么是死锁？", answerMd: "四个必要条件：互斥、占有并等待、不可抢占、循环等待。" },
      { prompt: "死锁是什么", answerMd: "互相等待" },
      { prompt: "HashMap 的原理" },
      { prompt: "简述 HashMap 原理" },
      { prompt: "什么是线程？" },
    ]);
    await login(page, email);
    await go(page, "/manage");
    await page.getByRole("link", { name: /重复题检查/ }).click();
    await expect(page.getByText("检查了 5 道使用中的题目，有 2 组")).toBeVisible();
    await ready(page);
    await noHorizontalOverflow(page);
    // Not a duplicate: remembered.
    const maps = page.getByRole("region").filter({ hasText: "HashMap" });
    await maps.getByRole("button", { name: "不是重复" }).click();
    await expect(maps).toHaveCount(0);

    const locks = page.getByRole("region").filter({ hasText: "死锁" });
    await locks.getByRole("listitem").filter({ hasText: "建议保留" }).getByRole("button", { name: "保留这道" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "合并" }).click();
    await expect(page.getByText("没有几乎相同的题目")).toBeVisible();
    await page.getByRole("button", { name: "查看" }).click();
    await expect(page).toHaveURL(new RegExp(`/questions/${first}$`));
    await expect(page.getByRole("main")).toContainText("什么是死锁");
    await go(page, "/manage/trash");
    await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "死锁是什么" })).toBeVisible();
  });
}

test("questions picked in the list can be merged by hand", async ({ page }) => {
  const email = await createAccount("dups-picked");
  await seedQuestions(email, [{ prompt: "聊聊索引" }, { prompt: "B+ 树为什么适合做索引" }]);
  await login(page, email);
  await go(page, "/questions");
  await ready(page);
  await page.getByRole("checkbox", { name: /选择本页 2 道/ }).check();
  await page.getByRole("button", { name: /更多/ }).click();
  await page.getByRole("menuitem", { name: /合并/ }).click();
  await expect(page.getByRole("heading", { name: "合并题目" })).toBeVisible();
  await ready(page);
  await page.getByRole("listitem").filter({ hasText: "B+ 树" }).getByRole("button", { name: "保留这道" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "合并" }).click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main")).toContainText("B+ 树");
});
