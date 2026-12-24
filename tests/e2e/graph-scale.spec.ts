import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

/** About 5,000 nodes: 30 topics, 2,000 knowledge items, 3,000 questions, 50 tags. */
async function seedLargeGraph(email: string) {
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const run = <T>(fn: Parameters<typeof withAdmin<T>>[0]) => withAdmin(fn, owner);
  const topics = await run((tx) => tx<{ id: string }[]>`INSERT INTO topics ${tx.values(Array.from({ length: 30 }, (_, i) => ({ ownerId: owner, name: `专题 ${i + 1}` })))} RETURNING id`);
  const tags = await run((tx) => tx<{ id: string }[]>`INSERT INTO tags ${tx.values(Array.from({ length: 50 }, (_, i) => ({ ownerId: owner, name: `标签 ${i + 1}` })))} RETURNING id`);
  const knowledge: { id: string }[] = [];
  for (let b = 0; b < 2000; b += 500) {
    knowledge.push(...(await run((tx) => tx<{ id: string }[]>`INSERT INTO knowledge_items ${tx.values(Array.from({ length: 500 }, (_, i) => ({ ownerId: owner, topicId: topics[(b + i) % 30].id, title: `知识点 ${b + i + 1}`, bodyMd: "正文" })))} RETURNING id`)));
  }
  for (let b = 0; b < 3000; b += 500) {
    const qs = await run((tx) => tx<{ id: string }[]>`INSERT INTO questions ${tx.values(Array.from({ length: 500 }, (_, i) => ({ ownerId: owner, topicId: topics[(b + i) % 30].id, type: "essay", prompt: `题目 ${b + i + 1}`, answerMd: "答案" })))} RETURNING id`);
    await run((tx) => tx`INSERT INTO question_knowledge ${tx.values(qs.map((q, i) => ({ ownerId: owner, questionId: q.id, knowledgeId: knowledge[(b + i) % 2000].id })))}`);
    await run((tx) => tx`INSERT INTO question_tags ${tx.values(qs.map((q, i) => ({ ownerId: owner, questionId: q.id, tagId: tags[(b + i) % 50].id })))}`);
  }
}

test("knowledge graph with ~5,000 nodes: the layout never blocks the page", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const email = await createAccount("graph-scale");
  await seedLargeGraph(email);
  await login(page, email);
  await page.addInitScript(() => {
    const w = window as unknown as { __longTasks: number[] };
    w.__longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longTasks.push(e.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  await go(page, "/graph");
  await ready(page);
  // Show the 3,000 questions too (hidden by default on large graphs).
  const start = Date.now();
  await page.getByRole("button", { name: /^题目/ }).click();
  await page.evaluate(() => ((window as unknown as { __longTasks: number[] }).__longTasks = []));
  // While the layout runs, the page still answers input promptly.
  const search = page.getByLabel("搜索节点");
  for (const q of ["知识点 1", "题目 29", "专题 3"]) {
    const t0 = Date.now();
    await search.fill(q);
    await expect(page.getByRole("listbox").getByRole("button").first()).toBeVisible();
    expect(Date.now() - t0, `search "${q}" while laying out`).toBeLessThan(1500);
  }
  await page.waitForTimeout(Math.max(0, 5000 - (Date.now() - start)));
  const tasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
  const longest = Math.max(0, ...tasks);
  const blocking = tasks.reduce((a, d) => a + Math.max(0, d - 50), 0);
  console.log(`graph-scale: ${tasks.length} long tasks, longest ${Math.round(longest)} ms, blocking ${Math.round(blocking)} ms`);
  expect(longest).toBeLessThan(600);

  // The list view of the same data opens quickly too.
  const t1 = Date.now();
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.getByRole("heading", { name: "列表视图" })).toBeVisible();
  // WebKit draws without a graphics card in CI, at a speed that varies from run to run.
  expect(Date.now() - t1).toBeLessThan(browserName === "webkit" ? 10_000 : 4000);
});
