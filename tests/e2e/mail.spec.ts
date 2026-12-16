import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, ready } from "./fixtures";

const MOCK_PORT = 3199;

/** The link in the latest message sent to `to` (read back from the mock SMTP server). */
async function mailedLink(to: string, path: string) {
  let found: { subject: string; text: string; html: string } | null = null;
  await expect
    .poll(async () => {
      const res = await fetch(`http://localhost:${MOCK_PORT}/__mail?to=${encodeURIComponent(to)}`);
      found = res.ok ? await res.json() : null;
      return found?.text ?? "";
    })
    .toContain(path);
  const m = /(http:\/\/\S+?token=[A-Za-z0-9_-]{43})/.exec(found!.text);
  expect(m, "a link in the message").toBeTruthy();
  // The HTML part carries the same link.
  expect(found!.html).toContain(m![1].replace(/&/g, "&amp;"));
  return { url: m![1], subject: found!.subject };
}

async function signIn(page: Page, email: string, password: string) {
  await go(page, "/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
}

test("forgot password: a link by email sets a new one, once; unknown addresses get the same answer", async ({ page, browser }) => {
  const email = await createAccount("forgot");
  // Another device stays signed in until the password changes.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, email, "e2e-password-123");
  await expect(otherPage).toHaveURL(/\/today$/);

  await go(page, "/login");
  await ready(page);
  await page.getByRole("link", { name: "忘记密码？" }).click();
  await expect(page.getByRole("heading", { name: "找回密码" })).toBeVisible();
  await page.getByLabel("邮箱").fill(email.toUpperCase());
  await page.getByRole("button", { name: "发送重置链接" }).click();
  await expect(page.getByRole("status")).toContainText("重置链接已经发到这个邮箱");

  const { url, subject } = await mailedLink(email, "/password/reset?token=");
  expect(subject).toBe("重置知拾密码");
  await go(page, url);
  await expect(page.getByRole("heading", { name: "设置新密码" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await page.locator("#password").fill("brand-new-pass");
  await page.locator("#confirm").fill("brand-new-pas");
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expect(page.getByText("两次输入的密码不一致")).toBeVisible();
  await page.locator("#confirm").fill("brand-new-pass");
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expect(page).toHaveURL(/\/today$/);

  // The other device was signed out; the old password no longer works, the new one does.
  await go(otherPage, "/today");
  await expect(otherPage).toHaveURL(/\/login/);
  await signIn(otherPage, email, "e2e-password-123");
  await expect(otherPage.getByText("邮箱或密码不正确。")).toBeVisible();
  await signIn(otherPage, email, "brand-new-pass");
  await expect(otherPage).toHaveURL(/\/today$/);
  await other.close();

  // The link is spent.
  await go(page, url);
  await expect(page.getByRole("heading", { name: "链接已失效" })).toBeVisible();

  // An address without an account: the same words, and no message.
  await page.context().clearCookies();
  await go(page, "/password/forgot");
  const stranger = `nobody-${Date.now()}@zhilecto.test`;
  await page.getByLabel("邮箱").fill(stranger);
  await page.getByRole("button", { name: "发送重置链接" }).click();
  await expect(page.getByRole("status")).toContainText("重置链接已经发到这个邮箱");
  await page.waitForTimeout(500);
  expect((await fetch(`http://localhost:${MOCK_PORT}/__mail?to=${encodeURIComponent(stranger)}`)).status).toBe(404);
});

test("public sign-up confirms the address by email before the account exists", async ({ page }) => {
  await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='public' WHERE id=1`);
  try {
    const email = `confirm-${Date.now()}@zhilecto.test`;
    await go(page, "/register");
    await ready(page);
    await page.locator("#name").fill("新同学");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("signup-pass-123");
    await page.locator("#confirm").fill("signup-pass-123");
    await page.getByRole("button", { name: "注册并验证邮箱" }).click();
    await expect(page.getByText("验证邮件已发送")).toBeVisible();
    await expect(page.getByRole("status")).toContainText(email);
    const first = await mailedLink(email, "/register/verify?token=");
    expect(first.subject).toBe("确认你的知拾账号");

    // Not an account yet: signing in says why.
    await signIn(page, email, "signup-pass-123");
    await expect(page.getByText(/这个邮箱的注册还没有完成验证/)).toBeVisible();

    // Sending again replaces the link.
    await go(page, "/register");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("signup-pass-123");
    await page.locator("#confirm").fill("signup-pass-123");
    await page.getByRole("button", { name: "注册并验证邮箱" }).click();
    await expect(page.getByText("验证邮件已发送")).toBeVisible();
    await page.getByRole("button", { name: "重新发送" }).click();
    await expect(page.getByText("已重新发送，之前的链接不再有效。")).toBeVisible();
    const latest = await mailedLink(email, "/register/verify?token=");
    expect(latest.url).not.toBe(first.url);

    // Opening the link only shows the page; the button creates the account and signs in.
    await go(page, latest.url);
    await expect(page.getByRole("heading", { name: "完成注册" })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    expect(await withAdmin((tx) => tx`SELECT 1 FROM users WHERE email = ${email}`)).toHaveLength(0);
    await page.getByRole("button", { name: "完成注册并登录" }).click();
    await expect(page).toHaveURL(/\/today$/);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM users WHERE email = ${email}`)).toHaveLength(1);

    // Every link for the address is now spent.
    await go(page, first.url);
    await expect(page.getByRole("heading", { name: "链接已失效" })).toBeVisible();
  } finally {
    await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='private' WHERE id=1`);
  }
});

test("changing the account's email: confirmed from the new inbox, the old one is told", async ({ page, browser }) => {
  const email = await createAccount("move");
  const target = `moved-${Date.now()}@e2e.local`;
  await signIn(page, email, "e2e-password-123");
  await expect(page).toHaveURL(/\/today$/);
  await go(page, "/manage/settings/account");
  await ready(page);

  await page.getByRole("button", { name: "更换邮箱" }).click();
  const dialog = page.getByRole("dialog", { name: "更换邮箱" });
  await dialog.locator("#new-email").fill(target.toUpperCase());
  await dialog.locator("#email-password").fill("wrong-password");
  await dialog.getByRole("button", { name: "发送确认邮件" }).click();
  await expect(dialog.getByText("登录密码不正确")).toBeVisible();
  await dialog.locator("#email-password").fill("e2e-password-123");
  await dialog.getByRole("button", { name: "发送确认邮件" }).click();
  await expect(dialog).toBeHidden();
  const waiting = page.getByTestId("email-change-pending");
  await expect(waiting).toContainText(target);
  // Until the link is used, the account keeps its address.
  await expect(page.locator("dd").getByText(email, { exact: true })).toBeVisible();

  // The link works in any browser (the phone that reads the mail need not be signed in), once.
  const { url, subject } = await mailedLink(target, "/email/confirm?token=");
  expect(subject).toBe("确认知拾账号的新邮箱");
  const phone = await browser.newContext();
  const phonePage = await phone.newPage();
  await go(phonePage, url);
  await expect(phonePage.getByRole("heading", { name: "确认新邮箱" })).toBeVisible();
  await expect(phonePage.getByText(target)).toBeVisible();
  await phonePage.getByRole("button", { name: "确认更换邮箱" }).click();
  await expect(phonePage.getByRole("status")).toContainText(`邮箱已更换为 ${target}`);
  await go(phonePage, url);
  await expect(phonePage.getByRole("heading", { name: "链接已失效" })).toBeVisible();
  await phone.close();

  // The old address hears about it, without the full new address.
  await expect
    .poll(async () => {
      const res = await fetch(`http://localhost:${MOCK_PORT}/__mail?to=${encodeURIComponent(email)}`);
      return res.ok ? ((await res.json()) as { subject: string; text: string }) : null;
    })
    .toMatchObject({ subject: "知拾账号的邮箱已更换", text: expect.stringContaining("mo****@e2e.local") });

  await page.reload();
  await expect(page.locator("dd").getByText(target, { exact: true })).toBeVisible();
  await expect(page.getByTestId("email-change-pending")).toHaveCount(0);

  // Sign-in now uses the new address.
  const fresh = await browser.newContext();
  const freshPage = await fresh.newPage();
  await signIn(freshPage, email, "e2e-password-123");
  await expect(freshPage.getByRole("alert")).toBeVisible();
  await signIn(freshPage, target, "e2e-password-123");
  await expect(freshPage).toHaveURL(/\/today$/);
  await fresh.close();
});

test("a pending email change can be sent again or cancelled", async ({ page }) => {
  const email = await createAccount("move-cancel");
  const target = `cancelled-${Date.now()}@e2e.local`;
  await signIn(page, email, "e2e-password-123");
  await expect(page).toHaveURL(/\/today$/);
  await go(page, "/manage/settings/account");
  await ready(page);
  await page.getByRole("button", { name: "更换邮箱" }).click();
  const dialog = page.getByRole("dialog", { name: "更换邮箱" });
  await dialog.locator("#new-email").fill(target);
  await dialog.locator("#email-password").fill("e2e-password-123");
  await dialog.getByRole("button", { name: "发送确认邮件" }).click();
  const first = await mailedLink(target, "/email/confirm?token=");

  const waiting = page.getByTestId("email-change-pending");
  await waiting.getByRole("button", { name: "重新发送" }).click();
  await expect(page.getByText(`已重新发送到 ${target}`)).toBeVisible();
  await expect.poll(async () => (await mailedLink(target, "/email/confirm?token=")).url).not.toBe(first.url);
  const second = await mailedLink(target, "/email/confirm?token=");

  await waiting.getByRole("button", { name: "取消更换" }).click();
  await expect(page.getByTestId("email-change-pending")).toHaveCount(0);
  for (const link of [first.url, second.url]) {
    await go(page, link);
    await expect(page.getByRole("heading", { name: "链接已失效" })).toBeVisible();
  }
  const [row] = await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE email = ${email}`);
  expect(row?.email).toBe(email);
});
