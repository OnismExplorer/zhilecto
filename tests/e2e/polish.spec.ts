import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importTypedCsv, login, ready } from "./fixtures";

async function ownerId(email: string) {
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  return id;
}

test("colour picker: a custom colour by HEX or RGB becomes the tag's colour", async ({ page }) => {
  await login(page, await createAccount("picker"));
  await importTypedCsv(page);
  await go(page, "/manage/tags");
  await ready(page);
  await page.getByRole("button", { name: "编辑 HTTP" }).click();
  const dialog = page.getByRole("dialog", { name: "编辑标签" });
  await dialog.getByRole("button", { name: "自定义颜色" }).click();
  await dialog.getByLabel("HEX").fill("6c5ce7");
  await expect(dialog.getByLabel("R 通道")).toHaveValue("108");
  await dialog.getByLabel("R 通道").fill("255");
  await expect(dialog.getByLabel("HEX")).toHaveValue("ff5ce7");
  await dialog.getByRole("slider", { name: "色相与饱和度" }).focus();
  await page.keyboard.press("ArrowRight");
  await dialog.getByLabel("HEX").fill("6c5ce7");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已保存标签「HTTP」")).toBeVisible();
  const label = page.getByRole("region", { name: "标签列表" }).locator('[data-label="custom"]').filter({ hasText: "HTTP" });
  await expect(label).toHaveAttribute("style", /--label-base:\s*#6c5ce7/);
  // Reopened, the picker starts at the custom colour; a palette colour is one click away.
  await page.getByRole("button", { name: "编辑 HTTP" }).click();
  await expect(dialog.getByLabel("HEX")).toHaveValue("6c5ce7");
  await expect(dialog.getByText("最近使用")).toBeVisible();
  await dialog.getByRole("radio", { name: "蓝", exact: true }).click();
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("region", { name: "标签列表" }).locator('[data-label="blue"]').filter({ hasText: "HTTP" })).toBeVisible();
});

test("topic and tag pages are paged, 10 per page", async ({ page }) => {
  const email = await createAccount("tag-pages");
  const owner = await ownerId(email);
  await withAdmin((tx) => tx`INSERT INTO tags ${tx.values(Array.from({ length: 13 }, (_, i) => ({ ownerId: owner, name: `标签${String(i + 1).padStart(2, "0")}` })))}`, owner);
  await login(page, email);
  await go(page, "/manage/tags");
  await ready(page);
  const list = page.getByRole("region", { name: "标签列表" });
  await expect(list.getByRole("listitem")).toHaveCount(10);
  const pager = list.getByRole("navigation", { name: "分页" });
  await expect(pager.getByText("第 1–10 个，共 13 个")).toBeVisible();
  await pager.getByRole("button", { name: "第 2 页" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("link", { name: "标签13：查看详情" })).toBeVisible();
});

test("practice result: mastery bars per topic, a spotlight with its knowledge, and a review of the wrong answers only", async ({ page }) => {
  const email = await createAccount("mastery");
  await login(page, email);
  await importTypedCsv(page);
  const owner = await ownerId(email);
  const [q] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE owner_id=${owner} AND external_id='type-net-304'`, owner);
  const [k] = await withAdmin((tx) => tx<{ id: string }[]>`INSERT INTO knowledge_items (owner_id, title, body_md) VALUES (${owner}, 'HTTP 缓存', '正文') RETURNING id`, owner);
  await withAdmin((tx) => tx`INSERT INTO question_knowledge (owner_id, question_id, knowledge_id) VALUES (${owner}, ${q.id}, ${k.id})`, owner);
  await go(page, `/questions/${q.id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await page.getByRole("radio", { name: /200 OK/ }).click();
  // The right answer turns green even though another option was chosen.
  await expect(page.getByRole("radio", { name: /304 Not Modified/ })).toHaveClass(/bg-good-soft/);
  await page.getByRole("button", { name: "查看本次结果" }).click();

  const board = page.getByRole("region", { name: "专题与标签掌握情况" });
  await expect(board.getByRole("button", { name: /专题「计算机网络」：正确率 0%/ })).toBeVisible();
  await board.getByRole("radio", { name: /^标签/ }).click();
  await board.getByRole("button", { name: /标签「HTTP」/ }).click();
  const spot = page.getByRole("dialog", { name: "HTTP" });
  await expect(spot).toContainText("关联本次 1 道题 · 其中答错 1 道");
  await expect(spot.getByRole("link", { name: "查看知识点「HTTP 缓存」" })).toHaveAttribute("href", `/knowledge/${k.id}`);
  await page.keyboard.press("Escape");
  await expect(spot).toHaveCount(0);

  await page.getByRole("button", { name: /协商缓存命中时/ }).click();
  await expect(page.getByText("错题回顾")).toBeVisible();
  await expect(page.getByText("1 / 1")).toBeVisible();
  await page.getByRole("button", { name: "看完了，返回结果" }).click();
  await expect(board).toBeVisible();
});

test("study plan: topics are chosen in a folded picker", async ({ page }) => {
  await login(page, await createAccount("plan-picker"));
  await importTypedCsv(page);
  await go(page, "/plans");
  await ready(page);
  await page.getByLabel("计划名称").fill("缓存专项");
  // The count on the button says what it counts: how many there are, then how many are picked.
  const picker = page.getByRole("button", { name: /^选择专题\s*共 \d+ 个/ });
  const total = Number((await picker.textContent())!.match(/共 (\d+) 个/)![1]);
  await picker.click();
  await page.getByRole("searchbox", { name: "搜索专题" }).fill("网络");
  await page.getByRole("group", { name: "可选的专题" }).getByRole("button", { name: /^计算机网络/ }).click();
  await page.getByRole("button", { name: /^完成/ }).click();
  await expect(page.getByRole("button", { name: "移除专题「计算机网络」" })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^调整专题\\s*已选 1/${total}`) })).toBeVisible();
  await page.getByRole("button", { name: /创建计划|保存/ }).click();
  await expect(page).toHaveURL(/\/plans\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "缓存专项" })).toBeVisible();
});

test("streak flame grows with right answers and goes out on a wrong one; result bars fill to their share", async ({ page }) => {
  const email = await createAccount("flame");
  const owner = await ownerId(email);
  const [t] = await withAdmin((tx) => tx<{ id: string }[]>`INSERT INTO topics (owner_id, name) VALUES (${owner}, '网络') RETURNING id`, owner);
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const [q] = await withAdmin(
      (tx) => tx<{ id: string }[]>`INSERT INTO questions (owner_id, topic_id, type, prompt, answer_key, answer_md) VALUES (${owner}, ${t.id}, 'judge', ${`陈述 ${i + 1} 是正确的`}, ${tx.json({ correct: true })}, '解析') RETURNING id`,
      owner,
    );
    ids.push(q.id);
  }
  const [session] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO practice_sessions (owner_id, kind, target_count, filter_snapshot, created_at, updated_at) VALUES (${owner}, 'custom', 4, ${tx.json({})}, ${new Date()}, ${new Date()}) RETURNING id`,
    owner,
  );
  await withAdmin((tx) => tx`INSERT INTO practice_session_items ${tx.values(ids.map((questionId, i) => ({ ownerId: owner, sessionId: session.id, questionId, position: i + 1 })))}`, owner);
  await login(page, email);
  await go(page, `/practice/${session.id}`);
  await ready(page);
  const header = page.locator("header");
  const answer = async (right: boolean) => {
    await page.getByRole("radio", { name: right ? /正确/ : /错误/ }).first().click();
  };
  await answer(true);
  await expect(header.getByRole("status", { name: /连对/ })).toHaveCount(0);
  await page.getByRole("button", { name: "下一题" }).click();
  await answer(true);
  await expect(header.getByRole("status", { name: "连对 2 题" })).toBeVisible();
  // Layout size (the flare animation scales it for a moment).
  const small = await header.locator(".zl-fire").evaluate((el) => (el as HTMLElement).offsetHeight);
  await page.getByRole("button", { name: "下一题" }).click();
  await answer(true);
  await expect(header.getByRole("status", { name: "连对 3 题" })).toBeVisible();
  const bigger = await header.locator(".zl-fire").evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(bigger).toBeGreaterThan(small);
  await page.getByRole("button", { name: "下一题" }).click();
  await answer(false);
  await expect(header.getByRole("status", { name: /连对中断/ })).toBeVisible();
  await expect(page.getByText("连对 3 题中断了")).toBeVisible();
  // The flame goes out and disappears.
  await expect(header.locator(".zl-fire")).toHaveCount(0, { timeout: 4000 });

  await page.getByRole("button", { name: "查看本次结果" }).click();
  const board = page.getByRole("region", { name: "专题与标签掌握情况" });
  await expect(board.getByRole("button", { name: /专题「网络」：正确率 75%/ })).toBeVisible();
  // The bar pours to 75% of its track.
  await expect
    .poll(async () => {
      const fill = await board.locator(".zl-liquid").first().boundingBox();
      const track = await board.locator(".zl-liquid").first().locator("..").boundingBox();
      return fill && track ? Math.round((fill.width / track.width) * 100) : 0;
    }, { timeout: 5000 })
    .toBeGreaterThanOrEqual(73);
});
