import { expect, test } from "@playwright/test";
import { createAccount, go, login, ready } from "./fixtures";
import { withAdmin } from "../../src/lib/db/core";

const MOCK = "http://localhost:3199";

async function setIdentity(identity: Record<string, unknown>) {
  const res = await fetch(`${MOCK}/__github/identity`, { method: "POST", body: JSON.stringify(identity) });
  expect(res.ok).toBe(true);
}

test("GitHub: first sign-in creates an account, sets a password, unlink and sign back in", async ({ page }) => {
  await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='public' WHERE id=1`);
  const id = Math.floor(Math.random() * 1e9);
  await setIdentity({ id, login: `octo${id}`, name: "八爪鱼", email: `octo${id}@e2e.local` });
  await go(page, "/login");
  await page.getByRole("link", { name: /使用 GitHub 登录/ }).click();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByText("八爪鱼").first()).toBeVisible();

  // Password-less account: set a password in settings, then unlinking becomes possible.
  await go(page, "/manage/settings/account");
  await ready(page); // fill only after hydration (slower engines)
  await expect(page.getByText(`已绑定 @octo${id}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "解绑" })).toBeDisabled();
  await page.getByLabel("新密码", { exact: true }).fill("github-pass-123");
  await page.getByLabel("确认新密码").fill("github-pass-123");
  await page.getByRole("button", { name: "设置密码" }).click();
  await expect(page.getByText("密码已设置")).toBeVisible();
  await page.getByRole("button", { name: "解绑" }).click();
  await expect(page.getByText("已解绑 GitHub")).toBeVisible();

  // The unlinked GitHub identity no longer signs in to this account; the email is taken.
  await page.getByRole("button", { name: "退出登录" }).first().click();
  await page.getByRole("link", { name: /使用 GitHub 登录/ }).click();
  await expect(page.getByText("这个 GitHub 邮箱已被一个知拾账号使用")).toBeVisible();

  // Email + new password works; linking from settings restores one-click sign-in.
  await page.getByLabel("邮箱").fill(`octo${id}@e2e.local`);
  await page.getByLabel("密码").fill("github-pass-123");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/today/);
  await go(page, "/manage/settings/account");
  await page.getByRole("link", { name: "绑定 GitHub" }).click();
  await expect(page.getByText("已绑定 GitHub，之后可以用 GitHub 一键登录")).toBeVisible();
  await page.getByRole("button", { name: "退出登录" }).first().click();
  await page.getByRole("link", { name: /使用 GitHub 登录/ }).click();
  await expect(page).toHaveURL(/\/today/);
});

test("GitHub: an identity linked to one account cannot be linked to another; state is verified", async ({ page }) => {
  const id = Math.floor(Math.random() * 1e9);
  const email = await createAccount("gh-link");
  await login(page, email);
  await setIdentity({ id, login: `link${id}`, name: null, email: null });
  await go(page, "/manage/settings/account");
  await page.getByRole("link", { name: "绑定 GitHub" }).click();
  await expect(page.getByText(`已绑定 @link${id}`)).toBeVisible();

  const other = await createAccount("gh-other");
  await page.getByRole("button", { name: "退出登录" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await login(page, other);
  await go(page, "/manage/settings/account");
  await page.getByRole("link", { name: "绑定 GitHub" }).click();
  await expect(page.getByText("这个 GitHub 账号已绑定到另一个知拾账号")).toBeVisible();

  // A callback without the matching state cookie is rejected (login CSRF).
  await go(page, "/api/auth/github/callback?code=forged&state=forged");
  await expect(page.getByText("授权请求已过期或来源无效")).toBeVisible();
});
