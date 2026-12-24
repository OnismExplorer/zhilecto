import { expect, test } from "@playwright/test";
import { createAccount, go, importTypedCsv, login, ready } from "./fixtures";

test("own synonyms widen the search and can be taken back", async ({ page }) => {
  await login(page, await createAccount("synonyms"));
  await importTypedCsv(page);
  await go(page, "/manage/settings#synonyms");
  await ready(page);
  const box = page.getByRole("region", { name: "搜索同义词" });
  const input = box.getByLabel(/添加一组同义词/);
  await input.fill("只有一个");
  await box.getByRole("button", { name: "添加" }).click();
  await expect(box.getByRole("alert")).toContainText("至少写两个");
  await input.fill("js，JavaScript");
  await input.press("Enter");
  await expect(box.getByRole("list", { name: "我的同义词" })).toContainText("JavaScript");
  await expect(input).toHaveValue("");

  await go(page, "/questions?q=js");
  await expect(page.getByText("也搜索了同义词：JavaScript")).toBeVisible();
  await page.getByRole("link", { name: "管理同义词" }).click();
  await expect(page).toHaveURL(/#synonyms/);
  await box.getByRole("button", { name: "删除：js、JavaScript" }).click();
  await expect(box.getByRole("list", { name: "我的同义词" })).toHaveCount(0);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(box.getByRole("list", { name: "我的同义词" })).toContainText("js");
  await expect(page.getByRole("button", { name: "撤销" })).toHaveCount(0);
});

test("the sidebar hides, reorders and folds entries, and keeps it with the account", async ({ page, browser }) => {
  const email = await createAccount("sidebar");
  await login(page, email);
  await ready(page);
  const nav = page.getByRole("navigation", { name: "主导航" }).first();
  const names = () => nav.getByRole("link").allInnerTexts().then((t) => t.map((x) => x.trim().split("\n")[0]));
  expect((await names()).slice(0, 4)).toEqual(["今日", "题库", "知识库", "考试"]);

  await page.getByRole("button", { name: "自定义侧边栏" }).click();
  const dialog = page.getByRole("dialog", { name: "自定义侧边栏" });
  await expect(dialog.getByRole("switch", { name: "今日" })).toHaveCount(0);
  await dialog.getByRole("switch", { name: "考试" }).click();
  // Only the two entries that change places move; the ones below stay under the pointer.
  const wrong = dialog.getByRole("listitem", { name: /^错题本/ });
  await wrong.locator("span").first().hover();
  await wrong.evaluate((el) => {
    const w = window as unknown as { __strayed: number };
    const place = () => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top; // whatever is scrolled
    const y = place();
    w.__strayed = 0;
    const watch = () => {
      w.__strayed = Math.max(w.__strayed, Math.abs(place() - y));
      requestAnimationFrame(watch);
    };
    watch();
  });
  await dialog.getByRole("button", { name: "上移：知识库" }).click();
  await expect(dialog.getByRole("listitem").nth(1)).toContainText("知识库");
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as unknown as { __strayed: number }).__strayed)).toBeLessThan(1);
  // Drag 错题本 to the top of its section.
  const row = dialog.getByRole("listitem", { name: /^错题本/ });
  await row.locator("span").first().hover(); // waits until the list has come to rest
  await page.mouse.down();
  await expect(row).toHaveAttribute("data-dragging", "true");
  const from = (await row.locator("span").first().boundingBox())!;
  const top = (await dialog.getByRole("listitem", { name: /^今日/ }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, top.y + 4, { steps: 8 });
  await expect(dialog.getByRole("listitem").first()).toContainText("错题本");
  await page.mouse.up();
  await expect(row).not.toHaveAttribute("data-dragging");
  // Let go beside the handle, downwards (the item itself moves in the document): it stays where it was put.
  const order = () => dialog.getByRole("listitem").evaluateAll((l) => l.slice(0, 5).map((x) => /今日|题库|知识库|考试|错题本/.exec(x.textContent!)?.[0]));
  expect(await order()).toEqual(["错题本", "今日", "知识库", "题库", "考试"]);
  const exam = dialog.getByRole("listitem", { name: /^考试/ });
  const height = (await exam.boundingBox())!.height;
  const drag = async (name: RegExp, by: number) => {
    const grip = dialog.getByRole("listitem", { name }).locator("span").first();
    await grip.hover();
    const at = (await grip.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2 + 90, at.y + at.height / 2 + by * height, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 + 3 * height, { steps: 4 });
    await page.mouse.move(at.x + at.width / 2, at.y - 3 * height, { steps: 4 });
  };
  await drag(/^知识库/, 1.3);
  expect(await order()).toEqual(["错题本", "今日", "题库", "知识库", "考试"]);
  await drag(/^知识库/, -1.3);
  expect(await order()).toEqual(["错题本", "今日", "知识库", "题库", "考试"]);
  await dialog.getByRole("button", { name: "完成" }).click();
  await expect.poll(async () => (await names()).slice(0, 4)).toEqual(["错题本", "今日", "知识库", "题库"]);
  await expect(nav.getByRole("link", { name: "考试" })).toHaveCount(0);

  // A folded section keeps only the page one is on.
  await nav.getByRole("button", { name: "进阶" }).click();
  await expect(nav.getByRole("link", { name: "学习计划" })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "进阶" })).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog", { name: "搜索与跳转" }).getByRole("option", { name: "学习计划" }).click();
  await expect(page).toHaveURL(/\/plans/);
  await expect(nav.getByRole("link", { name: "学习计划" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "学习概览" })).toHaveCount(0);

  // The same on another computer, from its first paint.
  const other = await browser.newContext();
  const second = await other.newPage();
  await login(second, email);
  const there = second.getByRole("navigation", { name: "主导航" }).first();
  await expect(there.getByRole("link").first()).toContainText("错题本");
  await expect(there.getByRole("link", { name: "考试" })).toHaveCount(0);
  await other.close();

  await page.getByRole("button", { name: "自定义侧边栏" }).click();
  await dialog.getByRole("button", { name: "恢复默认" }).click();
  await dialog.getByRole("button", { name: "完成" }).click();
  await expect.poll(async () => (await names()).slice(0, 4)).toEqual(["今日", "题库", "知识库", "考试"]);
  await expect(nav.getByRole("link", { name: "学习概览" })).toBeVisible();
});

test("a topic colour takes one tap; the wheel and HEX are behind 自定义颜色", async ({ page }) => {
  await login(page, await createAccount("colours"));
  await importTypedCsv(page);
  await go(page, "/manage/topics");
  await ready(page);
  await page.getByRole("region", { name: "专题列表" }).getByRole("checkbox", { name: "选择 JavaScript" }).click();
  await page.getByRole("button", { name: "改颜色" }).click();
  const dialog = page.getByRole("dialog", { name: "修改 1 个专题的颜色" });
  await expect(dialog.getByRole("radio", { name: "青", exact: true })).toBeVisible();
  const custom = dialog.getByRole("button", { name: "自定义颜色" });
  await expect(custom).toHaveAttribute("aria-expanded", "false");
  await custom.click();
  await dialog.getByLabel("HEX").fill("#336699");
  await expect(dialog.getByLabel("HEX")).toHaveValue("336699");
  await dialog.getByRole("button", { name: "应用" }).click();
  await expect(page.getByText("已修改 1 个专题的颜色")).toBeVisible();
});
