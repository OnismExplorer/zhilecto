import jsQR from "jsqr";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { totp } from "../../src/lib/auth/totp";
import { createAccount, go, login, PASSWORD, ready, selectValue } from "./fixtures";

const idOf = async (email: string) => (await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`))[0].id;

/** Signs in with the password only, in a fresh browser (no session). */
async function passwordStep(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await go(page, "/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  return { ctx, page };
}

test("two-step verification: turned on with an authenticator, asked at sign-in, recovery codes work once, turned off", async ({ page, browser }) => {
  const email = await createAccount("totp");
  await login(page, email);
  await go(page, "/manage/settings/account");
  await ready(page);
  const panel = page.getByTestId("two-factor");
  await expect(panel.getByText("未开启")).toBeVisible();
  await panel.getByRole("button", { name: "开启两步验证" }).click();
  const dialog = page.getByRole("dialog", { name: "开启两步验证" });
  await dialog.getByLabel("登录密码").fill("wrong-password");
  await dialog.getByRole("button", { name: "下一步" }).click();
  await expect(dialog.getByText("登录密码不正确")).toBeVisible();
  await dialog.getByLabel("登录密码").fill(PASSWORD);
  await dialog.getByRole("button", { name: "下一步" }).click();
  await expect(dialog.getByRole("img", { name: "验证器 App 扫描的二维码" })).toBeVisible();
  const secret = (await dialog.getByTestId("totp-secret").innerText()).replace(/\s/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await dialog.getByLabel("验证码").fill("000000");
  await dialog.getByRole("button", { name: "开启" }).click();
  await expect(dialog.getByText("验证码不正确，请输入验证器 App 中显示的 6 位数字")).toBeVisible();
  await dialog.getByLabel("验证码").fill(totp(secret));
  await dialog.getByRole("button", { name: "开启" }).click();
  await expect(page.getByTestId("recovery-codes").locator("li")).toHaveCount(10);
  const codes = (await page.getByTestId("recovery-codes").locator("li").allInnerTexts()).map((c) => c.trim());
  await page.getByRole("button", { name: "我已保存" }).click();
  await expect(panel.getByText("已开启")).toBeVisible();
  await expect(panel.getByText("剩余 10 个恢复码")).toBeVisible();

  // The password alone no longer signs in: the code is asked for, wrong codes are counted.
  {
    const { ctx, page: p } = await passwordStep(browser, email);
    await expect(p).toHaveURL(/\/login\/verify$/);
    await expect(p.getByRole("heading", { name: "两步验证" })).toBeVisible();
    await p.getByLabel("验证码").fill("000000");
    await p.getByRole("button", { name: "验证并登录" }).click();
    await expect(p.getByText("验证码不正确，还可以再试 4 次。")).toBeVisible();
    // The step after the one spent when turning it on (still within the accepted window).
    await p.getByLabel("验证码").fill(totp(secret, Date.now() + 30_000));
    await p.getByRole("button", { name: "验证并登录" }).click();
    await expect(p).toHaveURL(/\/today$/);
    // Without a waiting sign-in the page says so.
    await go(p, "/login/verify");
    await expect(p.getByRole("heading", { name: "登录已过期" })).toBeVisible();
    await ctx.close();
  }

  // A recovery code instead of the app, once; the account is told.
  {
    const { ctx, page: p } = await passwordStep(browser, email);
    await expect(p).toHaveURL(/\/login\/verify$/);
    await p.getByRole("button", { name: "手机不在身边？使用恢复码" }).click();
    await p.getByLabel("恢复码").fill(codes[0]);
    await p.getByRole("button", { name: "验证并登录" }).click();
    await expect(p).toHaveURL(/\/today$/);
    await ctx.close();
  }
  {
    const { ctx, page: p } = await passwordStep(browser, email);
    await p.getByRole("button", { name: "手机不在身边？使用恢复码" }).click();
    await p.getByLabel("恢复码").fill(codes[0]);
    await p.getByRole("button", { name: "验证并登录" }).click();
    await expect(p.getByText("验证码不正确，还可以再试 4 次。")).toBeVisible();
    // Giving up returns to the sign-in page.
    await p.getByRole("button", { name: "取消登录" }).click();
    await expect(p).toHaveURL(/\/login$/);
    await ctx.close();
  }
  const userId = await idOf(email);
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM notifications WHERE owner_id = ${userId} AND title = '用恢复码登录了'`);
  expect(Number(n)).toBe(1);

  // Turning it off takes a code (a recovery code here) and the password.
  await go(page, "/manage/settings/account");
  await ready(page);
  await expect(panel.getByText("剩余 9 个恢复码")).toBeVisible();
  await panel.getByRole("button", { name: "关闭两步验证" }).click();
  const off = page.getByRole("dialog", { name: "关闭两步验证" });
  await off.getByLabel("验证码").fill(codes[1]);
  await off.getByLabel("登录密码").fill(PASSWORD);
  await off.getByRole("button", { name: "关闭两步验证" }).click();
  await expect(panel.getByText("未开启")).toBeVisible();
  const { ctx, page: p } = await passwordStep(browser, email);
  await expect(p).toHaveURL(/\/today$/);
  await ctx.close();
});

test("roles: a super administrator makes a role and gives it; its holder sees only what it allows", async ({ page, browser }) => {
  const rootEmail = await createAccount("root", { admin: true });
  const staffEmail = await createAccount("staff");
  const plainEmail = await createAccount("plain");
  await login(page, rootEmail);
  await go(page, "/admin/roles");
  await ready(page);
  await expect(page.getByTestId("role-super")).toContainText(rootEmail);
  await page.getByRole("button", { name: "新建角色" }).click();
  const dialog = page.getByRole("dialog", { name: "新建角色" });
  const name = `客服-${Date.now() % 100000}`;
  await dialog.getByLabel("名称").fill(name);
  // Managing accounts ticks seeing them too.
  await dialog.getByRole("checkbox", { name: /^管理用户/ }).click();
  await expect(dialog.getByRole("checkbox", { name: /^查看用户/ })).toBeChecked();
  await dialog.getByRole("button", { name: "创建" }).click();
  const row = page.getByTestId("role-row").filter({ hasText: name });
  await expect(row).toContainText("查看用户");
  await expect(row).toContainText("管理用户");

  await go(page, `/admin/users/${await idOf(staffEmail)}`);
  await ready(page);
  await page.getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "保存角色" }).click();
  await expect(page.getByText("角色已保存")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

  const ctx = await browser.newContext();
  const staff = await ctx.newPage();
  await login(staff, staffEmail);
  // A partial role also gets the way in from the first screen, named by its role.
  await expect(staff.getByRole("link", { name: /站点后台/ })).toContainText(name);
  await go(staff, "/admin");
  const nav = staff.getByRole("navigation", { name: "后台导航" }).first();
  await expect(nav.getByRole("link", { name: "用户" })).toBeVisible();
  for (const hidden of ["邀请", "公告", "角色与权限", "操作日志", "站点设置"]) await expect(nav.getByRole("link", { name: hidden })).toHaveCount(0);
  await expect(staff.getByTestId("admin-role").first()).toHaveText(name);
  // A page outside the role sends back to the overview, which says why.
  await go(staff, "/admin/invites");
  await expect(staff).toHaveURL(/\/admin\?denied=invites\.manage$/);
  await expect(staff.getByText("你的角色没有「邀请」权限")).toBeVisible();
  // Accounts can be managed (not deleted), the super administrator not at all.
  await go(staff, `/admin/users/${await idOf(plainEmail)}`);
  await expect(staff.getByRole("button", { name: "强制下线" })).toBeVisible();
  await expect(staff.getByRole("button", { name: "删除账号" })).toHaveCount(0);
  await go(staff, `/admin/users/${await idOf(rootEmail)}`);
  await ready(staff);
  await staff.getByRole("button", { name: "强制下线" }).click();
  await expect(staff.getByText("这个账号拥有你没有的管理权限，不能由你操作。")).toBeVisible();
  await ctx.close();

  // Taking the role away closes the console.
  await go(page, `/admin/users/${await idOf(staffEmail)}`);
  await ready(page);
  await page.getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "保存角色" }).click();
  await expect(page.getByText("角色已保存")).toBeVisible();
  const again = await browser.newContext();
  const s2 = await again.newPage();
  await login(s2, staffEmail);
  await expect(s2.getByRole("link", { name: /站点后台/ })).toHaveCount(0);
  expect((await s2.goto("/admin"))?.status()).toBe(404);
  await again.close();
});

test("announcements that cannot be closed stay up without a close button", async ({ page, browser }) => {
  const rootEmail = await createAccount("announcer", { admin: true });
  const readerEmail = await createAccount("reader");
  await login(page, rootEmail);
  await go(page, "/admin/announcements");
  await ready(page);
  await page.getByRole("button", { name: "发布公告" }).click();
  const dialog = page.getByRole("dialog", { name: "发布公告" });
  const title = `停机维护 ${Date.now() % 100000}`;
  await dialog.getByLabel("标题").fill(title);
  await dialog.getByRole("switch", { name: /允许关闭/ }).click();
  await expect(dialog.getByText("不显示关闭按钮，一直显示到结束时间")).toBeVisible();
  await dialog.getByRole("button", { name: "发布" }).click();
  const item = page.locator("li").filter({ hasText: title });
  await expect(item.getByText("不可关闭").first()).toBeVisible();

  const ctx = await browser.newContext();
  const reader = await ctx.newPage();
  await login(reader, readerEmail);
  const banner = reader.getByRole("status").filter({ hasText: title });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole("button", { name: /关闭公告/ })).toHaveCount(0);
  await ctx.close();
  await withAdmin((tx) => tx`DELETE FROM announcements WHERE title = ${title}`);
});

test("announcements: previewed before publishing, taken down and back up; closing one can be undone, on every device", async ({ page, browser }) => {
  const rootEmail = await createAccount("announcer2", { admin: true });
  const readerEmail = await createAccount("reader2");
  await login(page, rootEmail);
  await go(page, "/admin/announcements");
  await ready(page);
  await page.getByRole("button", { name: "发布公告" }).click();
  const dialog = page.getByRole("dialog", { name: "发布公告" });
  const title = `新功能上线 ${Date.now() % 100000}`;
  await dialog.getByLabel("标题").fill(title);
  await dialog.getByLabel("正文").fill("每周挑战开放了");
  // The preview follows what is typed, styled as on 今日.
  const preview = dialog.getByRole("region", { name: "首页显示效果" });
  await expect(preview).toContainText(title);
  await expect(preview).toContainText("每周挑战开放了");
  await expect(preview).toContainText("发布后立即显示");
  await dialog.getByRole("button", { name: "发布" }).click();
  const item = page.locator("li").filter({ hasText: title });
  await expect(item.getByText("显示中")).toBeVisible();

  // Two devices of the same reader.
  const ctxA = await browser.newContext();
  const a = await ctxA.newPage();
  await login(a, readerEmail);
  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await login(b, readerEmail);
  const closeLabel = `关闭公告「${title}」`;
  const bannerA = a.getByRole("button", { name: closeLabel, exact: true });
  const bannerB = b.getByRole("button", { name: closeLabel, exact: true });
  await expect(bannerA).toBeVisible();
  await ready(a);
  await bannerA.click();
  await expect(bannerA).toHaveCount(0);
  // Undo: back here, and never gone on the other device.
  await a.getByRole("button", { name: "撤销" }).click();
  await expect(bannerA).toBeVisible();
  await go(b, "/today");
  await expect(bannerB).toBeVisible();
  // Closed for good: gone on the other device too.
  await bannerA.click();
  await expect(a.getByRole("button", { name: "撤销" })).toBeVisible();
  await a.waitForTimeout(500);
  await go(b, "/today");
  await expect(bannerB).toHaveCount(0);

  // 下线 is reversible (unlike 删除) and logged.
  await item.getByRole("button", { name: `下线「${title}」` }).click();
  await expect(item.getByText("已结束")).toBeVisible();
  await item.getByRole("button", { name: `重新上线「${title}」` }).click();
  await expect(item.getByText("显示中")).toBeVisible();
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM admin_audit_log WHERE action IN ('announcement.unpublish', 'announcement.republish')`);
  expect(Number(n)).toBeGreaterThanOrEqual(2);
  await ctxA.close();
  await ctxB.close();
  await withAdmin((tx) => tx`DELETE FROM announcements WHERE title = ${title}`);
});

/** Reads the QR code in the bottom-right corner of the card the page shows. */
async function cardQr(page: Page) {
  const corner = await page.getByTestId("invite-card").evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext("2d")!;
    const img = ctx.getImageData(600, 860, 480, 580);
    return { w: img.width, h: img.height, data: Array.from(img.data) };
  });
  return jsQR(new Uint8ClampedArray(corner.data), corner.w, corner.h)?.data ?? null;
}

test("invites come as a card whose QR code, with the logo in it, opens the invite", async ({ page }) => {
  const rootEmail = await createAccount("inviter", { admin: true });
  await login(page, rootEmail);
  await go(page, "/admin/invites");
  await ready(page);
  await page.getByRole("button", { name: "生成链接" }).click();
  const link = await page.locator("code").filter({ hasText: "/register?invite=" }).innerText();
  await page.getByRole("button", { name: "生成邀请卡片" }).click();
  const dialog = page.getByRole("dialog", { name: "邀请卡片" });
  await expect(dialog.getByTestId("invite-card")).toBeVisible();
  await expect.poll(() => cardQr(page), { timeout: 20_000 }).toBe(link);
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "保存图片" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^知拾邀请-\d{4}-\d{2}-\d{2}\.png$/);
  const bytes = await (await download.createReadStream()).toArray();
  expect(Buffer.concat(bytes).subarray(1, 4).toString()).toBe("PNG");
  // The link on the card works.
  await page.context().clearCookies();
  await go(page, new URL(link).pathname + new URL(link).search);
  await expect(page.getByRole("button", { name: "注册" }).first()).toBeVisible();
});

test("the audit log keeps each kind of change for the time set in 站点设置", async ({ page }) => {
  const rootEmail = await createAccount("keeper", { admin: true });
  await login(page, rootEmail);
  await go(page, "/admin/audit");
  await expect(page.getByTestId("audit-retention")).toContainText("新建 一年 · 修改 一年 · 删除 两年");
  await page.getByTestId("audit-retention").getByRole("link", { name: "修改" }).click();
  await expect(page).toHaveURL(/\/admin\/settings#audit-retention$/);
  await ready(page);
  await selectValue(page.locator("#keep-create"), "180");
  await page.getByRole("button", { name: "保存保留时间" }).click();
  await expect(page.getByText("已保存。超过保留时间的日志会在几分钟内自动删除。")).toBeVisible();
  await go(page, "/admin/audit");
  await expect(page.getByTestId("audit-retention")).toContainText("新建 半年 · 修改 一年 · 删除 两年");
  await expect(page.getByText("修改日志保留").first()).toBeVisible();
  // Put back for the other tests.
  await withAdmin((tx) => tx`UPDATE system_settings SET audit_keep_create = 365 WHERE id = 1`);
});
