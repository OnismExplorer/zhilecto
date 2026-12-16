"use server";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { withSystem, withUser } from "@/lib/db";
import { clientAddress } from "@/lib/client-address";
import { actionMail, mailConfigured, mailLink, sendMail } from "@/lib/mail";
import { cancelEmailChange, pendingEmailChange, requestEmailChange } from "./email-change";
import { allowLoginAttempt, allowMail, recordLoginFailure, recordMail } from "./throttle";
import { confirmTotpSetup, disableTotp, regenerateRecoveryCodes, startTotpSetup, verifySecondFactor } from "./two-factor";
import { handOverGroups } from "@/features/groups/service";

const passwordInput = z
  .object({
    current: z.string().max(200).optional().default(""),
    next: z.string().min(8, "新密码至少 8 位").max(200, "密码过长"),
    confirm: z.string().max(200),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "两次输入的密码不一致" });

/** Sets (GitHub-only accounts), changes or (after a reset) replaces the password; other devices are signed out. */
export async function changePasswordAction(input: unknown) {
  return authed(async (user) => {
    const data = passwordInput.parse(input);
    const hash = await hashPassword(data.next);
    const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
    const keep = createHash("sha256").update(token).digest("hex");
    await withSystem(async (tx) => {
      const [row] = await tx<{ passwordHash: string | null; mustChangePassword: boolean }[]>`SELECT password_hash, must_change_password FROM users WHERE id = ${user.id}`;
      // After an administrator's reset the account has just signed in with the one-time password:
      // it chooses its own without typing that again, but may not keep it.
      if (row?.mustChangePassword) {
        if (row.passwordHash && (await verifyPassword(data.next, row.passwordHash))) {
          throw new ActionFailure("VALIDATION", "新密码不能与临时密码相同。", { fieldErrors: { next: "请设置一个新的密码" } });
        }
      } else if (row?.passwordHash && !(await verifyPassword(data.current, row.passwordHash))) {
        throw new ActionFailure("VALIDATION", "当前密码不正确。", { fieldErrors: { current: "当前密码不正确" } });
      }
      await tx`UPDATE users SET password_hash = ${hash}, must_change_password = ${false} WHERE id = ${user.id}`;
      await tx`DELETE FROM auth_sessions WHERE user_id = ${user.id} AND token_hash <> ${keep}`;
    });
    revalidatePath("/manage/settings/account");
  });
}

/** Removes the GitHub link. Requires a password so the account stays reachable. */
export async function unlinkGithubAction() {
  return authed(async (user) => {
    await withSystem(async (tx) => {
      const [row] = await tx<{ passwordHash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
      if (!row?.passwordHash) throw new ActionFailure("CONFLICT", "请先设置登录密码，再解绑 GitHub，否则将无法登录。");
      await tx`DELETE FROM oauth_accounts WHERE user_id = ${user.id} AND provider = 'github'`;
    });
    revalidatePath("/manage/settings/account");
  });
}

const emailInput = z.object({
  email: z.string().trim().toLowerCase().max(320, "邮箱过长").email("请输入有效的邮箱地址"),
  password: z.string().max(200).optional().default(""),
});

/** The message that confirms a new address (sent to that address). Not exported: this file's exports are server actions. */
function emailChangeMessage(to: string, token: string) {
  return actionMail({
    to,
    subject: "确认知拾账号的新邮箱",
    heading: "确认使用这个邮箱",
    lines: ["你的知拾账号申请改用这个邮箱登录、接收重置密码等邮件。点下面的按钮完成更换。", "链接 24 小时内有效。"],
    action: "确认更换邮箱",
    href: mailLink(`/email/confirm?token=${token}`),
    note: "如果不是你本人操作，请忽略这封邮件，账号的邮箱不会改变。",
  });
}

async function sendEmailChange(userId: string, email: string) {
  const client = await clientAddress();
  if (!(await allowMail("email", email, client))) throw new ActionFailure("LIMIT", "发送验证邮件过于频繁，请 10 分钟后再试。");
  const change = await requestEmailChange(userId, email);
  await recordMail("email", change.email, client);
  try {
    await sendMail(emailChangeMessage(change.email, change.token));
  } catch (err) {
    console.error("email change confirmation failed", err);
    await cancelEmailChange(userId);
    throw new ActionFailure("ERROR", "验证邮件没有发出去，请稍后再试。如果一直失败，请联系管理员。");
  }
  return { email: change.email };
}

/**
 * Sends a confirmation link to a new address for the account (it takes effect once the link is
 * used). Accounts with a password confirm it, so an unattended signed-in browser is not enough
 * to move the account to someone else's inbox.
 */
export async function requestEmailChangeAction(input: unknown) {
  return authed(async (user) => {
    if (!mailConfigured()) throw new ActionFailure("ERROR", "此站点没有配置邮件服务，暂时不能更换邮箱。");
    const data = emailInput.parse(input);
    const [row] = await withSystem((tx) => tx<{ passwordHash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`);
    if (row?.passwordHash && !(await verifyPassword(data.password, row.passwordHash))) {
      throw new ActionFailure("VALIDATION", "登录密码不正确。", { fieldErrors: { password: "登录密码不正确" } });
    }
    const sent = await sendEmailChange(user.id, data.email);
    revalidatePath("/manage/settings/account");
    return sent;
  });
}

/** Sends the waiting change's link again (a new link; the earlier one stops working). */
export async function resendEmailChangeAction() {
  return authed(async (user) => {
    if (!mailConfigured()) throw new ActionFailure("ERROR", "此站点没有配置邮件服务。");
    const pending = await pendingEmailChange(user.id);
    if (!pending) throw new ActionFailure("NOT_FOUND", "没有等待确认的邮箱更换，请重新填写。");
    const sent = await sendEmailChange(user.id, pending.email);
    revalidatePath("/manage/settings/account");
    return sent;
  });
}

export async function cancelEmailChangeAction() {
  return authed(async (user) => {
    await cancelEmailChange(user.id);
    revalidatePath("/manage/settings/account");
  });
}

export async function updateDisplayNameAction(name: string) {
  return authed(async (user) => {
    const n = z.string().trim().max(50, "名称最多 50 字").parse(name);
    await withSystem((tx) => tx`UPDATE users SET display_name = ${n || null} WHERE id = ${user.id}`);
    revalidatePath("/", "layout");
  });
}

/**
 * Deletes the signed-in account and everything it owns (questions, knowledge, records,
 * attachments, banks it created). Accounts with a password must confirm it; others type their
 * email address.
 */
export async function deleteAccountAction(input: unknown) {
  return authed(async (user) => {
    const { password, email } = z.object({ password: z.string().max(200).default(""), email: z.string().max(200).default("") }).parse(input);
    const [row] = await withSystem((tx) => tx<{ passwordHash: string | null; email: string }[]>`SELECT password_hash, email FROM users WHERE id = ${user.id}`);
    if (!row) throw new ActionFailure("NOT_FOUND", "账号不存在。");
    const ok = row.passwordHash ? await verifyPassword(password, row.passwordHash) : email.trim().toLowerCase() === row.email.toLowerCase();
    if (!ok) throw new ActionFailure("VALIDATION", row.passwordHash ? "密码不正确。" : "邮箱不一致。");
    await withUser(user.id, async (tx) => {
      await handOverGroups(tx, user.id);
      if (tx.dialect === "postgres") await tx`SELECT app.delete_current_account()`;
      else await tx`DELETE FROM users WHERE id = ${user.id}`;
    });
    (await cookies()).delete(SESSION_COOKIE);
  });
}

// ---- Two-step verification ------------------------------------------------------------------

async function requirePassword(userId: string, password: string) {
  const [row] = await withSystem((tx) => tx<{ passwordHash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${userId}`);
  if (row?.passwordHash && !(await verifyPassword(password, row.passwordHash))) {
    throw new ActionFailure("VALIDATION", "登录密码不正确。", { fieldErrors: { password: "登录密码不正确" } });
  }
}

/** A code from the app or a recovery code, counted like sign-in attempts (wrong ones are throttled). */
async function requireSecondFactor(user: { id: string; email: string }, code: string) {
  const email = user.email.toLowerCase();
  const client = await clientAddress();
  if (!(await allowLoginAttempt(email, client))) throw new ActionFailure("LIMIT", "尝试次数过多，请 10 分钟后再试。");
  if (!(await verifySecondFactor(user.id, code))) {
    await recordLoginFailure(email, client);
    throw new ActionFailure("VALIDATION", "验证码不正确。", { fieldErrors: { code: "验证码或恢复码不正确" } });
  }
}

const passwordOnly = z.object({ password: z.string().max(200).default("") });
const codeOnly = z.object({ code: z.string().trim().min(1, "请输入验证码").max(40) });

/** Starts setting up: the password again (when the account has one), then a secret to scan. */
export async function startTwoFactorAction(input: unknown) {
  return authed(async (user) => {
    await requirePassword(user.id, passwordOnly.parse(input).password);
    return startTotpSetup(user.id, user.email);
  });
}

/** Turns two-step verification on with the first code; returns the recovery codes (shown once). */
export async function confirmTwoFactorAction(input: unknown) {
  return authed(async (user) => {
    const codes = await confirmTotpSetup(user.id, codeOnly.parse(input).code);
    revalidatePath("/manage/settings/account");
    return { codes };
  });
}

export async function disableTwoFactorAction(input: unknown) {
  return authed(async (user) => {
    const data = codeOnly.extend(passwordOnly.shape).parse(input);
    await requirePassword(user.id, data.password);
    await requireSecondFactor(user, data.code);
    await disableTotp(user.id);
    revalidatePath("/manage/settings/account");
  });
}

export async function regenerateRecoveryCodesAction(input: unknown) {
  return authed(async (user) => {
    await requireSecondFactor(user, codeOnly.parse(input).code);
    const codes = await regenerateRecoveryCodes(user.id);
    revalidatePath("/manage/settings/account");
    return { codes };
  });
}
