import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importTypedCsv, login, noHorizontalOverflow, ready } from "./fixtures";

test("topics and tags: dedicated pages, colour and description, links to their questions and knowledge", async ({ page }) => {
  await login(page, await createAccount("taxonomy"));
  await importTypedCsv(page);

  // Imported content created the topics and tags.
  await go(page, "/manage");
  await ready(page);
  await page.getByRole("link", { name: /^专题 · \d+/ }).click();
  await expect(page.getByRole("heading", { name: "专题", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "编辑 计算机网络" }).click();
  let dialog = page.getByRole("dialog", { name: "编辑专题" });
  await dialog.getByRole("radio", { name: "蓝", exact: true }).click();
  await dialog.getByLabel("说明（可选）").fill("TCP/IP、HTTP 与缓存");
  await expect(dialog.getByRole("radio", { name: "蓝", exact: true })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已保存专题「计算机网络」")).toBeVisible();
  await expect(page.getByRole("region", { name: "专题列表" }).getByText("TCP/IP、HTTP 与缓存")).toBeVisible();

  // The topic's page: description, mastery, its questions; practice or open them all.
  await page.getByRole("link", { name: "计算机网络：查看详情" }).click();
  await expect(page).toHaveURL(/\/manage\/topics\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "计算机网络" })).toBeVisible();
  await expect(page.getByText("TCP/IP、HTTP 与缓存")).toBeVisible();
  await expect(page.getByRole("region", { name: "掌握情况" })).toContainText("未练习");
  await expect(page.getByRole("button", { name: "练习这个专题" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("link", { name: /在题库中查看全部 \d+ 道/ }).click();
  await expect(page).toHaveURL(/\/questions\?topic=/);
  await expect(page.locator('[data-label="blue"]').first()).toContainText("计算机网络");

  // A question shows the coloured topic, which links back to the topic's page.
  await page.getByText("协商缓存命中时，服务器返回的状态码是？").click();
  await page.locator('a[data-label="blue"]').filter({ hasText: "计算机网络" }).click();
  await expect(page).toHaveURL(/\/manage\/topics\//);

  // Tags: create one with a colour, configure an imported one, follow it to its questions.
  await go(page, "/manage/tags");
  await ready(page);
  await page.getByRole("button", { name: "新建标签" }).click();
  dialog = page.getByRole("dialog", { name: "新建标签" });
  await dialog.getByLabel("名称").fill("重点");
  await dialog.getByRole("radio", { name: "紫", exact: true }).click();
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已新建标签「重点」")).toBeVisible();
  await expect(page.getByRole("region", { name: "标签列表" }).locator('[data-label="purple"]').filter({ hasText: "重点" })).toBeVisible();
  await page.getByRole("button", { name: "编辑 HTTP" }).click();
  dialog = page.getByRole("dialog", { name: "编辑标签" });
  await dialog.getByRole("radio", { name: "琥珀", exact: true }).click();
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已保存标签「HTTP」")).toBeVisible();
  await page.getByRole("link", { name: "HTTP：查看详情" }).click();
  await expect(page.getByRole("heading", { name: "HTTP" })).toBeVisible();
  await page.getByRole("link", { name: /在题库中查看全部 \d+ 道/ }).click();
  await expect(page).toHaveURL(/\/questions\?tag=/);
  await expect(page.locator('[data-label="amber"]').first()).toContainText("HTTP");
  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, "/manage/tags");
  await noHorizontalOverflow(page);
});

test("knowledge base: topics and tags fold into one filter panel", async ({ page }) => {
  const email = await createAccount("knowledge-filter");
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  await withAdmin(async (tx) => {
    const [t] = await tx<{ id: string }[]>`INSERT INTO topics (owner_id, name, color) VALUES (${owner}, '网络', 'blue') RETURNING id`;
    await tx`INSERT INTO topics (owner_id, name) VALUES (${owner}, '空专题')`;
    await tx`INSERT INTO knowledge_items (owner_id, topic_id, title, body_md) VALUES (${owner}, ${t.id}, 'HTTP 缓存', '正文'), (${owner}, NULL, '未分类的知识', '正文')`;
  }, owner);
  await login(page, email);
  await go(page, "/knowledge");
  await ready(page);
  // Collapsed: no list of topics until asked for.
  const toggle = page.getByRole("button", { name: /专题与标签/ });
  // One filter area: the button shares its row with the other filters, under the only search box.
  await expect(page.getByRole("search")).toHaveCount(1);
  const starred = (await page.getByRole("button", { name: "收藏", exact: true }).boundingBox())!;
  expect(Math.abs((await toggle.boundingBox())!.y - starred.y)).toBeLessThan(8);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const panel = page.locator("#knowledge-filters");
  await expect(panel).toHaveAttribute("inert", "");
  expect((await panel.boundingBox())?.height ?? 0).toBeLessThan(1);
  await toggle.click();
  await expect(panel).not.toHaveAttribute("inert");
  await expect(panel.getByRole("link", { name: /^网络/ })).toBeVisible();
  // Topics without knowledge are left out; searching narrows the lists.
  await expect(panel.getByText("空专题")).toHaveCount(0);
  await panel.getByLabel("搜索专题或标签").fill("网");
  await panel.getByRole("link", { name: /^网络/ }).click();
  await expect(page).toHaveURL(/topic=/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("HTTP 缓存")).toBeVisible();
  await expect(page.getByText("未分类的知识")).toHaveCount(0);
  await page.getByRole("link", { name: "清除专题：网络" }).click();
  await expect(page.getByText("未分类的知识")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await toggle.click();
  await noHorizontalOverflow(page);
});

test("heatmap tooltips stay on screen at the edges; the count field keeps its unit clear", async ({ page }) => {
  await login(page, await createAccount("heatmap"));
  await go(page, "/me");
  await ready(page);
  const cells = page.locator('span[style*="zl-fade"]');
  const viewport = page.viewportSize()!;
  for (const cell of [cells.first(), cells.last()]) {
    await cell.hover();
    const tip = await page.getByRole("tooltip").boundingBox();
    expect(tip).not.toBeNull();
    expect(tip!.x).toBeGreaterThanOrEqual(0);
    expect(tip!.y).toBeGreaterThanOrEqual(0);
    expect(tip!.x + tip!.width).toBeLessThanOrEqual(viewport.width);
  }
  await importTypedCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("radio", { name: /自由练习/ }).click();
  // The panel slides in; measure once it has settled.
  await page.waitForFunction(() => (document.querySelector(".zl-swap")?.getAnimations() ?? []).every((a) => a.playState === "finished"));
  const input = page.getByLabel("自定义题量");
  await input.fill("50");
  const box = (await input.boundingBox())!;
  const unit = (await input.locator("xpath=following-sibling::span[1]").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(unit.x + 0.5);
  expect(await input.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
