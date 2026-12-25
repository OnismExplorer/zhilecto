import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

// In WebKit a page with a service worker sends its requests past page.route().
test.use({ serviceWorkers: "block" });

const fixture = (name: string) => path.resolve("tests/fixtures", name);
const items = (email: string) =>
  withAdmin((tx) => tx<{ title: string; bodyMd: string; summary: string; sourceUrl: string | null }[]>`
    SELECT k.title, k.body_md, k.summary, k.source_url FROM knowledge_items k JOIN users u ON u.id=k.owner_id WHERE u.email=${email} ORDER BY k.title`);

test("a Word file: headings, table, picture and equation, cut into notes", async ({ page }) => {
  const email = await createAccount("doc-word");
  await login(page, email);
  await go(page, "/manage/import?type=document");
  await ready(page);
  await page.locator('input[type="file"]').setInputFiles(fixture("notes.docx"));
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("操作系统复习");
  await page.getByRole("radio", { name: "按一级标题拆成 3 条" }).click();
  await page.getByRole("button", { name: "预览 3 条" }).click();
  await expect(page.getByRole("button", { name: "导入 3 篇" })).toBeVisible();
  // Back keeps the conversion.
  await page.getByRole("button", { name: "重新选择" }).click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("操作系统复习");
  await page.getByRole("radio", { name: "按一级标题拆成 3 条" }).click();
  await page.getByRole("button", { name: "预览 3 条" }).click();
  await page.getByRole("button", { name: "导入 3 篇" }).click();
  await expect(page.getByText("批量导入完成")).toBeVisible();
  const saved = await items(email);
  expect(saved.map((k) => k.title).sort()).toEqual(["内存", "操作系统复习", "进程"].sort());
  const memory = saved.find((k) => k.title === "内存")!;
  expect(`${memory.summary}\n${memory.bodyMd}`).toMatch(/!\[\]\(\/api\/attachments\/[0-9a-f-]{36}\)/);
  expect(memory.bodyMd).toContain("$T_{avg}=\\frac{1}{n}\\sum_{i=1}^n {t_i}$");
  expect(memory.bodyMd).toContain("| LRU | 低\\|稳定 |");
});

test("a PDF with Chinese fonts that are not in the file, and one that is only a scan", async ({ page }) => {
  const email = await createAccount("doc-pdf");
  await login(page, email);
  await go(page, "/manage/import?type=document");
  await ready(page);
  const input = page.locator('input[type="file"]');
  await input.setInputFiles(fixture("scan.pdf"));
  await expect(page.getByText("应该是扫描件或图片")).toBeVisible();
  await input.setInputFiles(fixture("lecture.pdf"));
  const body = page.locator("#doc-body");
  await expect(body).toHaveValue(/^# 第1章 传输层\n\n传输控制协议是一种面向连接的、可靠的、基于字节流的传输层通信协议，由标准文档定义，它在不可靠的网络上提供可靠的传输。\n\n- 序号与确认\n- 滑动窗口\n\n下面是一段程序：\n\n```\nint main\(\) \{\n {4}return 0;\n\}\n```/);
  await expect(body).not.toHaveValue(/计算机网络讲义/);
});

test("web pages and pasted content; addresses inside the network are refused", async ({ page }) => {
  const email = await createAccount("doc-web");
  await login(page, email);
  await go(page, "/manage/import?type=document");
  await ready(page);
  const field = page.locator("#doc-text");
  await field.fill("https://127.0.0.1/admin");
  await page.getByRole("button", { name: "读取网页" }).click();
  await expect(page.getByText("不允许访问内网地址")).toBeVisible();

  await page.route("**/api/import/webpage", (r) => r.fulfill({ json: { ok: true, data: { html: readFileSync(fixture("article.html"), "utf8"), url: "https://blog.example.com/cache.html" } } }));
  await field.fill("https://blog.example.com/cache.html");
  await page.getByRole("button", { name: "读取网页" }).click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("浏览器缓存详解");
  const body = page.locator("#doc-body");
  await expect(body).toHaveValue(/```nginx\nlocation \/ \{\n {2}expires 7d;\n\}\n```/);
  await expect(body).toHaveValue(/\$\\frac\{h\}\{n\}\$/);
  await expect(body).toHaveValue(/!\[流程\]\(https:\/\/img\.example\.com\/a\.png\)/);
  await expect(body).not.toHaveValue(/备案号|归档/);
  await page.getByRole("button", { name: "预览 1 条" }).click();
  await page.getByRole("button", { name: "导入 1 篇" }).click();
  await expect(page.getByText("批量导入完成")).toBeVisible();
  expect(await items(email)).toMatchObject([{ title: "浏览器缓存详解", sourceUrl: "https://blog.example.com/cache.html" }]);

  await go(page, "/manage/import?type=document");
  await ready(page);
  await field.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/html", "<h2>限流算法</h2><p>常见的有<b>令牌桶</b>与漏桶两种做法。</p><script>alert(1)</script><ul><li>固定窗口</li></ul>");
    data.setData("text/plain", "限流算法\n常见的有令牌桶与漏桶两种做法。\n固定窗口");
    // Not a ClipboardEvent: Firefox empties the data of one made by a script.
    el.dispatchEvent(Object.defineProperty(new Event("paste", { bubbles: true, cancelable: true }), "clipboardData", { value: data }));
  });
  await expect(body).toHaveValue("## 限流算法\n\n常见的有**令牌桶**与漏桶两种做法。\n\n- 固定窗口");
});

test("a document goes to 拆题 on the AI page", async ({ page }) => {
  const email = await createAccount("doc-ai", { sharedModel: true });
  await login(page, email);
  await go(page, "/manage/import?type=document");
  await ready(page);
  await page.locator("#doc-text").fill("线程池参数\n核心线程数、最大线程数、队列与拒绝策略决定任务怎么排队。");
  await page.getByRole("button", { name: "继续" }).click();
  await page.getByRole("button", { name: "AI 拆题" }).click();
  await expect(page).toHaveURL(/\/manage\/ai/);
  await expect(page.locator("#ai-text")).toHaveValue(/核心线程数、最大线程数/);
});
