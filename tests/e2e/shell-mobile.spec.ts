import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login, ready } from "./fixtures";

test("phones: 今日 sits in the middle of the tab bar, held it peeks at today, and the dock fans its tools out", async ({ page }) => {
  const email = await createAccount("shell");
  await login(page, email);
  await importSampleCsv(page);

  // The site opens on 今日, which is the lens in the middle with two tabs on each side.
  await go(page, "/");
  await expect(page).toHaveURL(/\/today$/);
  const nav = page.getByRole("navigation", { name: "主导航" }).last();
  await expect(nav.getByRole("link")).toHaveText(["题库", "考试", "今日", "知识", "我的"]);
  const today = nav.getByRole("link", { name: "今日" });
  await expect(today).toHaveAttribute("aria-current", "page");
  const box = (await today.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);

  // At the top the dock is only a handle at the edge; a screen or so down its core comes out.
  const handle = page.getByRole("button", { name: "打开快捷工具" });
  // The dock's core (named 快捷工具, or 收起快捷工具 while its tools are out).
  const core = page.locator('button[aria-controls="zl-dock-tools"]');
  await expect(handle).toBeVisible();
  await expect(core).toBeHidden();
  // Scrolled once the page has its full height (it may still be streaming in).
  await ready(page);
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(core).toBeVisible({ timeout: 1000 });
  }).toPass();
  // Clear of the screen's edge.
  await expect.poll(async () => { const b = (await core.boundingBox())!; return width - (b.x + b.width); }).toBeGreaterThanOrEqual(18);
  const c = (await core.boundingBox())!;

  // A tap fans the tools out round it, every one on screen.
  const tools = page.getByRole("list", { name: "工具" });
  await core.click();
  await expect(core).toHaveAttribute("aria-expanded", "true");
  await expect(core).toHaveAccessibleName("收起快捷工具");
  for (const name of ["回到顶部", "搜索", "深色", "收起工具坞"]) {
    const b = (await tools.getByRole("button", { name }).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(width);
  }
  // The theme switches from there (and the dock stays open to see it); Escape folds it.
  await tools.getByRole("button", { name: "深色" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(tools.getByRole("button", { name: "浅色" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "浅色" })).toBeHidden();
  await expect(core).toBeFocused();

  // Press the core and slide onto 回到顶部 (straight up): one gesture.
  await core.click();
  // Measured once the arc has sprung out (it is straight above the core).
  const topTool = tools.getByRole("button", { name: "回到顶部" });
  await expect.poll(async () => c.y - (await topTool.boundingBox())!.y).toBeGreaterThan(60);
  await page.waitForTimeout(400);
  const up = (await topTool.boundingBox())!;
  expect(Math.abs(up.x + up.width / 2 - (c.x + c.width / 2))).toBeLessThan(3);
  await page.keyboard.press("Escape");
  // (Once the theme's reveal has finished: a view transition takes the touches while it runs.)
  await expect.poll(() => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[aria-controls="zl-dock-tools"]'), [c.x + c.width / 2, c.y + c.height / 2])).toBe(true);
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width / 2, c.y - 20, { steps: 4 });
  await page.mouse.move(up.x + up.width / 2, up.y + up.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(core).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();

  // Put away from the dock itself, and brought back in the settings.
  await handle.click();
  await tools.getByRole("button", { name: "收起工具坞" }).click();
  await expect(page.getByText("工具坞已收起")).toBeVisible();
  await expect(handle).toHaveCount(0);
  await go(page, "/manage/settings/appearance");
  const dockSwitch = page.getByRole("switch", { name: "显示工具坞" });
  await expect(dockSwitch).not.toBeChecked();
  await dockSwitch.click();
  await expect(handle).toBeVisible();
  await go(page, "/today");

  // 今日 is a glass filled by the day's study: nothing yet, then half of the goal (10).
  await expect(today).toHaveAccessibleName("今日，已学 0 / 10 次");
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  await withAdmin(async (tx) => {
    await tx`UPDATE profiles SET daily_goal = 10 WHERE owner_id = ${u.id}`;
    await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u.id}, ${day}, 5) ON CONFLICT (owner_id, day) DO UPDATE SET count = 5`;
  }, u.id);
  await page.reload();
  await expect(today).toHaveAccessibleName("今日，已学 5 / 10 次");
  await expect.poll(() => today.locator(".zl-glass").evaluate((el) => getComputedStyle(el).getPropertyValue("--level").trim())).toBe("0.5");

  // Held down, 今日 opens a peek at today instead of the page.
  await nav.getByRole("link", { name: "题库" }).click();
  await expect(page).toHaveURL(/\/questions/);
  await ready(page);
  const g = (await today.boundingBox())!;
  const peek = page.getByRole("dialog", { name: "今日速览" });
  // A synthetic hold (pressed, not released); pressed again if the page was still settling.
  await expect(async () => {
    await today.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true, clientX: g.x + g.width / 2, clientY: g.y + 10, button: 0 });
    await expect(peek).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  await expect(peek).toContainText("5");
  await expect(peek).toContainText("再学 5 次就灌满");
  await today.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
  await page.keyboard.press("Escape");
  await expect(peek).toBeHidden();
  await expect(page).toHaveURL(/\/questions/);

  // Another tab: 今日 is no longer the current page.
  await expect(today).not.toHaveAttribute("aria-current", "page");
});

test("phones: page transitions never snapshot the whole page, so the bars stay; the theme switch does", async ({ page }) => {
  const email = await createAccount("bars");
  await login(page, email);
  await go(page, "/today");
  const read = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      const now = () => ({ name: getComputedStyle(root).viewTransitionName, clip: getComputedStyle(root, "::view-transition").clipPath });
      const plain = now();
      root.classList.add("zl-theme-vt");
      const theme = now();
      root.classList.remove("zl-theme-vt");
      return { plain: plain.name, theme: theme.name, themeClip: theme.clip };
    });
  expect(await read()).toEqual({ plain: "none", theme: "root", themeClip: "none" });
});
