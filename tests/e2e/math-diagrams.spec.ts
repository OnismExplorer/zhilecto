import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

const BODY = "## 复杂度 $O(n)$\n\n一本书 $5，两本 $9。当 $1 \\le n \\le 10^5$ 时：\n\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$\n\n## 流程\n\n```mermaid\nflowchart LR\n  A[客户端] --> B{有缓存？}\n  B -- 有 --> C[直接返回]\n```\n\n## 写错的图\n\n```mermaid\nflowchart LR\n  A[[[\n```\n";

test("formulas and diagrams are drawn in notes, previews and lists, in both themes", async ({ page }) => {
  const email = await createAccount("math");
  await login(page, email);
  const [{ id }] = await withAdmin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`;
    return tx<{ id: string }[]>`INSERT INTO knowledge_items(owner_id,title,body_md) VALUES(${u.id},'求和公式',${BODY}) RETURNING id`;
  });
  const refused: string[] = [];
  page.on("console", (m) => /Content Security Policy|Refused to/.test(m.text()) && refused.push(m.text()));

  await go(page, `/knowledge/${id}`);
  const body = page.locator(".prose-zl").first();
  await expect(body.locator(".katex-display .mfrac")).toBeVisible();
  await expect(body.getByText("一本书 $5，两本 $9。")).toBeVisible();
  // The fonts come from the site itself.
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family === "KaTeX_Main" && f.status === "loaded"))).toBe(true);
  // An exponent is smaller than what it stands on (the stylesheet belongs to the renderer's version).
  const size = (text: string) => body.locator(".katex-html .mord", { hasText: new RegExp(`^${text}$`) }).first().evaluate((n) => n.getBoundingClientRect().height);
  expect(await size("5")).toBeLessThan((await size("0")) * 0.85);
  // The table of contents shows the formula as text and still finds its heading.
  await expect(page.getByRole("link", { name: "复杂度 O(n)" }).first()).toHaveAttribute("href", new RegExp(`#${encodeURIComponent("h-复杂度-o-n")}$|#h-复杂度-o-n$`));
  await expect(page.locator("#h-复杂度-o-n")).toBeVisible();

  const drawing = body.locator(".zl-diagram svg").first();
  await expect(drawing).toBeVisible();
  await expect(drawing).toContainText("有缓存？");
  await expect(body.getByText("这张图没能画出来")).toBeVisible();
  await expect(body.locator("pre", { hasText: "A[[[" })).toBeVisible();
  const fill = () => drawing.locator(".node rect, .node path, .node polygon").first().evaluate((n) => getComputedStyle(n).fill);
  const light = await fill();
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await expect.poll(fill).not.toBe(light);

  await body.getByRole("button", { name: "放大查看流程图" }).click();
  await expect(page.getByRole("dialog", { name: "流程图" }).locator("svg").last()).toBeVisible();
  await page.keyboard.press("Escape");
  // The page is not wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(refused).toEqual([]);
});

test("the editor inserts formulas and diagrams around the selected text", async ({ page }) => {
  const email = await createAccount("math-editor");
  await login(page, email);
  await go(page, "/knowledge/new");
  await ready(page);
  const area = page.locator("#bodyMd");
  await area.fill("快排是 n log n 的");
  await area.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 11));
  await page.getByRole("button", { name: "插入公式或图" }).click();
  await page.getByRole("menuitem", { name: /行内公式/ }).click();
  await expect(area).toHaveValue("快排是 $n log n$ 的");
  await expect(area).toBeFocused();
  await area.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.getByRole("button", { name: "插入公式或图" }).click();
  await page.getByRole("menuitem", { name: "流程图" }).click();
  await expect(area).toHaveValue(/\n\n```mermaid\nflowchart LR/);
  if (!(await page.locator(".zl-diagram").first().isVisible())) {
    const preview = page.getByRole("tab", { name: "预览" }).first();
    if (await preview.isVisible()) await preview.click();
  }
  await expect(page.locator(".zl-diagram svg").first()).toBeVisible();
  await expect(page.locator(".zl-field .katex").first()).toBeVisible();
});
