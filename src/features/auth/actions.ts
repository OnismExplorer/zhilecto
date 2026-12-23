"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { DUMMY_HASH, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";
import { safeNext } from "@/lib/safe-next";
import { clientAddress } from "@/lib/client-address";
import { system, withAdmin } from "@/lib/db";
import { currentMaintenance } from "@/lib/maintenance";
import { recordLogin } from "@/lib/auth/login-events";
import { deploymentMode } from "@/features/system/service";
import { ActionFailure } from "@/lib/action-failure";
import { signUpWithEmail } from "./signup";
import { allowLoginAttempt, allowMail, allowSignup, recordLoginFailure, recordMail, recordSignup, resetLoginFailures } from "./throttle";
import { actionMail, mailConfigured, mailLink, sendMail } from "@/lib/mail";
import { confirmEmailChange, isPlaceholderEmail } from "./email-change";
import { beginSecondStep, challengeToken, clearChallengeCookie } from "./second-step";
import { consumeLoginChallenge, failLoginChallenge, findLoginChallenge, totpEnabled, verifySecondFactor } from "./two-factor";
import { notify } from "@/features/notifications/service";
import { confirmPendingSignup, createPasswordReset, createPendingSignup, hasPendingSignup, redeemPasswordReset, renewPendingSignup } from "./recovery";

export type LoginState = { error?: string; email?: string };

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("请输入有效的邮箱地址"),
  password: z.string().min(1, "请输入密码").max(200),
  next: z.string().optional(),
});


export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "请检查输入", email };

  const client = await clientAddress();
  if (!(await allowLoginAttempt(parsed.data.email, client))) {
    return { error: "尝试次数过多，请 10 分钟后再试。", email };
  }

  const rows = await system()<{ id: string; passwordHash: string | null; mustChangePassword: boolean }[]>`
    SELECT id, password_hash, must_change_password FROM users WHERE lower(email) = ${parsed.data.email} AND disabled_at IS NULL`;
  const user = rows[0];
  // Accounts created through GitHub have no password until one is set in settings.
  const ok = await verifyPassword(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.passwordHash || !ok) {
    await recordLoginFailure(parsed.data.email, client);
    // A wrong password for a real account shows in its sign-in history.
    if (user?.passwordHash) await recordLogin(user.id, "password", false);
    if (!user && (await hasPendingSignup(parsed.data.email))) {
      return { error: "这个邮箱的注册还没有完成验证。请打开验证邮件中的链接，或回到注册页重新发送。", email };
    }
    return { error: "邮箱或密码不正确。", email };
  }
  // Two-step verification: the password was right, the code is still to come. Failures are not
  // reset yet, so guessing codes counts against the same limit as guessing passwords.
  if (await totpEnabled(user.id)) redirect(await beginSecondStep(user.id, "password", parsed.data.next ? safeNext(parsed.data.next) : null));
  await resetLoginFailures(parsed.data.email);
  await createSession(user.id, "password");
  redirect(user.mustChangePassword ? "/password" : safeNext(parsed.data.next));
}

export type SecondStepState = { error?: string; expired?: boolean };

/**
 * The second step of a sign-in: the six-digit code from the authenticator app, or a recovery code.
 * Wrong codes count as failed sign-ins for the address (the login throttle), and five end this
 * sign-in; the account is told about that in its notifications.
 */
export async function verifySecondStep(_prev: SecondStepState, formData: FormData): Promise<SecondStepState> {
  const token = await challengeToken();
  const challenge = await findLoginChallenge(token);
  if (!token || !challenge) {
    await clearChallengeCookie();
    return { error: "这次登录已过期，请重新输入密码登录。", expired: true };
  }
  const code = String(formData.get("code") ?? "").trim().slice(0, 40);
  if (!code) return { error: "请输入验证码。" };
  const email = challenge.email.toLowerCase();
  const client = await clientAddress();
  if (!(await allowLoginAttempt(email, client))) return { error: "尝试次数过多，请 10 分钟后再试。" };
  const kind = await verifySecondFactor(challenge.userId, code);
  if (!kind) {
    await recordLoginFailure(email, client);
    const left = await failLoginChallenge(token);
    if (!left) {
      await clearChallengeCookie();
      await recordLogin(challenge.userId, challenge.method, false);
      await withAdmin((tx) =>
        notify(tx, challenge.userId, {
          kind: "account",
          title: "有人多次输错两步验证码",
          body: "刚才有一次登录输对了密码，但两步验证码连续错误，登录已被拦下。如果不是你本人，请立即修改密码。",
          href: "/manage/settings/account",
        }),
      );
      return { error: "验证码错误次数过多，这次登录已取消。请重新输入密码登录。", expired: true };
    }
    return { error: `验证码不正确，还可以再试 ${left} 次。` };
  }
  if (!(await consumeLoginChallenge(token))) return { error: "这次登录已过期，请重新输入密码登录。", expired: true };
  await clearChallengeCookie();
  await resetLoginFailures(email);
  await createSession(challenge.userId, challenge.method);
  if (kind === "recovery") {
    await withAdmin((tx) =>
      notify(tx, challenge.userId, {
        kind: "account",
        title: "用恢复码登录了",
        body: "这次登录用掉了一个恢复码。剩余的恢复码不多时，可以在「账号与安全」中重新生成。",
        href: "/manage/settings/account",
      }),
    );
  }
  redirect(challenge.mustChangePassword ? "/password" : safeNext(challenge.next ?? undefined));
}

/** Gives up on a sign-in waiting for its code (back to the sign-in page). */
export async function cancelSecondStep() {
  const token = await challengeToken();
  if (token) await consumeLoginChallenge(token);
  await clearChallengeCookie();
  redirect("/login");
}

const SIGNUP_CLOSED = "站点维护中，暂时不能注册新账号，请稍后再来。";

export type RegisterState = {
  error?: string;
  field?: "name" | "email" | "password" | "confirm";
  values?: { name: string; email: string };
  /** Mail is configured: the account waits for its address to be confirmed. `id` resends the link. */
  sent?: { email: string; id: string };
};

const registerSchema = z
  .object({
    name: z.string().trim().max(50, "名称最多 50 字"),
    email: z.string().trim().toLowerCase().max(200, "邮箱过长").email("请输入有效的邮箱地址"),
    password: z.string().min(8, "密码至少 8 位").max(200, "密码过长"),
    confirm: z.string().max(200),
    next: z.string().optional(),
  })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "两次输入的密码不一致" });

/**
 * Public sign-up with email and password. Only while the site is a public system (an
 * administrator's choice) or with an invite; five sign-ups per client address per 10 minutes.
 * When the site can send mail, the address must be confirmed first: the account is created when
 * the link in the message is opened (see recovery.ts). Otherwise it is created and signed in at once.
 */
export async function register(_prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const raw = { name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") };
  if (await currentMaintenance()) return { error: SIGNUP_CLOSED, values: raw };
  const invite = typeof formData.get("invite") === "string" && formData.get("invite") ? String(formData.get("invite")) : null;
  if (!invite && (await deploymentMode()) !== "public") return { error: "此站点为私人部署，不开放注册。", values: raw };
  const parsed = registerSchema.safeParse({ ...raw, password: formData.get("password") ?? "", confirm: formData.get("confirm") ?? "", next: formData.get("next") ?? undefined });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "请检查输入", field: issue?.path[0] as RegisterState["field"], values: raw };
  }
  const client = await clientAddress();
  if (!(await allowSignup(client))) return { error: "注册过于频繁，请 10 分钟后再试。", values: raw };
  await recordSignup(client);
  if (mailConfigured()) return registerWithConfirmation(parsed.data, invite, client, raw);
  let userId: string | null;
  try {
    userId = await signUpWithEmail({ ...parsed.data, invite });
  } catch (err) {
    if (err instanceof ActionFailure) return { error: err.message, values: raw };
    throw err;
  }
  if (!userId) return { error: "这个邮箱已经注册过了，请直接登录。", field: "email", values: raw };
  await createSession(userId, invite ? "invite" : "register");
  redirect(safeNext(parsed.data.next));
}

async function registerWithConfirmation(
  data: z.output<typeof registerSchema>,
  invite: string | null,
  client: string,
  raw: { name: string; email: string },
): Promise<RegisterState> {
  if (!(await allowMail("signup", data.email, client))) return { error: "发送验证邮件过于频繁，请 10 分钟后再试。", values: raw };
  let pending;
  try {
    pending = await createPendingSignup({ email: data.email, password: data.password, name: data.name, invite, next: data.next ? safeNext(data.next) : null });
  } catch (err) {
    if (err instanceof ActionFailure) return { error: err.message, values: raw };
    throw err;
  }
  if (!pending) return { error: "这个邮箱已经注册过了，请直接登录。", field: "email", values: raw };
  await recordMail("signup", data.email, client);
  try {
    await sendMail(signupMessage(pending.email, pending.token));
  } catch (err) {
    console.error("sign-up confirmation mail failed", err);
    return { error: "验证邮件没有发出去，请稍后再试。如果一直失败，请联系管理员。", values: raw };
  }
  return { sent: { email: pending.email, id: pending.id } };
}

function signupMessage(email: string, token: string) {
  return actionMail({
    to: email,
    subject: "确认你的知拾账号",
    heading: "确认邮箱，完成注册",
    lines: ["有人用这个邮箱注册了知拾。如果是你，点下面的按钮完成注册，就能开始整理自己的题库。", "链接 24 小时内有效。"],
    action: "完成注册",
    href: mailLink(`/register/verify?token=${token}`),
    note: "如果不是你本人注册，请忽略这封邮件，不会创建任何账号。",
  });
}

export type ResendState = { error?: string; resent?: number };

/** Sends the confirmation again (a new link; the earlier one stops working). */
export async function resendSignup(_prev: ResendState, formData: FormData): Promise<ResendState> {
  if (!mailConfigured()) return { error: "此站点没有配置邮件服务。" };
  if (await currentMaintenance()) return { error: SIGNUP_CLOSED };
  const client = await clientAddress();
  const renewed = await renewPendingSignup(String(formData.get("id") ?? ""));
  if (!renewed) return { error: "这次注册已经失效，请重新填写注册信息。" };
  if (!(await allowMail("signup", renewed.email, client))) return { error: "发送过于频繁，请 10 分钟后再试。" };
  await recordMail("signup", renewed.email, client);
  try {
    await sendMail(signupMessage(renewed.email, renewed.token));
  } catch (err) {
    console.error("sign-up confirmation mail failed", err);
    return { error: "验证邮件没有发出去，请稍后再试。" };
  }
  return { resent: Date.now() };
}

/** Opens the account a confirmation link was sent for (the button on /register/verify). */
export async function confirmSignup(_prev: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  if (await currentMaintenance()) return { error: "站点维护中，暂时不能完成注册。链接仍然有效，请稍后再打开一次。" };
  let result;
  try {
    result = await confirmPendingSignup(String(formData.get("token") ?? ""));
  } catch (err) {
    if (err instanceof ActionFailure) return { error: err.message };
    throw err;
  }
  if (!result.ok) return { error: result.reason === "taken" ? "这个邮箱已经注册过了，请直接登录。" : "链接已失效或已经用过，请重新注册。" };
  await createSession(result.userId, result.invited ? "invite" : "register");
  redirect(safeNext(result.next ?? undefined));
}

export type ForgotState = { error?: string; sent?: string };

/**
 * Sends a reset link when the email belongs to an account. The answer is the same either way and
 * the lookup and the message happen after the response, so neither the words nor the timing
 * tell whether an address is registered.
 */
export async function forgotPassword(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  if (!mailConfigured()) return { error: "此站点没有配置邮件服务，请联系管理员重置密码。" };
  const parsed = z.string().trim().toLowerCase().max(200).email("请输入有效的邮箱地址").safeParse(formData.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "请输入有效的邮箱地址" };
  const email = parsed.data;
  const client = await clientAddress();
  if (!(await allowMail("reset", email, client))) return { error: "请求过于频繁，请 10 分钟后再试。" };
  await recordMail("reset", email, client);
  after(async () => {
    try {
      const reset = await createPasswordReset(email);
      if (!reset) return;
      await sendMail(
        actionMail({
          to: reset.email,
          subject: "重置知拾密码",
          heading: "重置密码",
          lines: ["我们收到了重置这个账号密码的请求。点下面的按钮设置新密码，设置后其他设备会退出登录。", "链接 30 分钟内有效，只能使用一次。"],
          action: "设置新密码",
          href: mailLink(`/password/reset?token=${reset.token}`),
          note: "如果不是你本人操作，请忽略这封邮件，密码不会改变。",
        }),
      );
    } catch (err) {
      console.error("password reset mail failed", err);
    }
  });
  return { sent: email };
}

export type ResetState = { error?: string; field?: "password" | "confirm" };

const resetSchema = z
  .object({ token: z.string().max(100), password: z.string().min(8, "密码至少 8 位").max(200, "密码过长"), confirm: z.string().max(200) })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "两次输入的密码不一致" });

/** Saves the new password from a reset link and signs in on this device (every other one is signed out). */
export async function resetPassword(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const parsed = resetSchema.safeParse({ token: formData.get("token") ?? "", password: formData.get("password") ?? "", confirm: formData.get("confirm") ?? "" });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "请检查输入", field: issue?.path[0] === "confirm" ? "confirm" : "password" };
  }
  const userId = await redeemPasswordReset(parsed.data.token, parsed.data.password);
  if (!userId) return { error: "链接已失效或已经用过，请重新申请重置密码。" };
  // The link proves the mailbox, not the authenticator: two-step verification still applies.
  if (await totpEnabled(userId)) redirect(await beginSecondStep(userId, "password", "/today"));
  await resetLoginFailures((await system()<{ email: string }[]>`SELECT email FROM users WHERE id = ${userId}`)[0]?.email.toLowerCase() ?? "");
  await createSession(userId, "password");
  redirect("/today");
}

export type EmailConfirmState = { error?: string; changed?: string };

/**
 * Puts the confirmed address on the account (from the link sent to it; the browser need not be
 * signed in). The old address is told afterwards, so a change nobody asked for does not go
 * unnoticed.
 */
export async function confirmEmailChangeAction(_prev: EmailConfirmState, formData: FormData): Promise<EmailConfirmState> {
  if (await currentMaintenance()) return { error: "站点维护中，暂时不能更换邮箱。链接仍然有效，请稍后再打开一次。" };
  const result = await confirmEmailChange(String(formData.get("token") ?? ""));
  if (!result.ok) {
    return { error: result.reason === "taken" ? "这个邮箱已被另一个账号使用，不能更换。" : "链接已失效或已经用过，请在「账号与安全」中重新申请。" };
  }
  if (mailConfigured() && !isPlaceholderEmail(result.from)) {
    after(async () => {
      try {
        await sendMail(emailChangedNotice(result.from, result.to));
      } catch (err) {
        console.error("email change notice failed", err);
      }
    });
  }
  return { changed: result.to };
}

/** "a****@example.com": enough to recognise one's own address, not to learn someone's. */
function masked(email: string) {
  const at = email.lastIndexOf("@");
  const name = email.slice(0, at);
  return `${name.slice(0, Math.min(2, Math.max(1, name.length - 1)))}****${email.slice(at)}`;
}

function emailChangedNotice(from: string, to: string) {
  return actionMail({
    to: from,
    subject: "知拾账号的邮箱已更换",
    heading: "你的账号已改用新邮箱",
    lines: [`你的知拾账号邮箱已从这个地址改为 ${masked(to)}。之后登录、重置密码请使用新邮箱。`, "这个地址以后不会再收到账号相关的邮件。"],
    action: "查看账号安全",
    href: mailLink("/manage/settings/account"),
    note: "如果不是你本人操作，说明有人登录了你的账号：请立即联系管理员找回账号。",
  });
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
