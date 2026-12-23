import "server-only";
import { redirect } from "next/navigation";
import { githubConfig } from "@/lib/auth/github";
import { getSessionUser } from "@/lib/auth/session";
import { GITHUB_ERRORS } from "@/features/auth/github-service";
import { deploymentMode } from "@/features/system/service";
import { wechatEnabled } from "@/features/auth/wechat";
import { isMiniProgramRequest } from "@/features/miniprogram/server";
import { checkInvite, INVITE_REFUSAL } from "@/features/admin/invites";
import { mailConfigured } from "@/lib/mail";
import { currentMaintenance } from "@/lib/maintenance";

type Params = Record<string, string | string[] | undefined>;

/**
 * Everything the sign-in stage shows, for either side of it: /login and /register render the same
 * stage (switching between them slides it in place), so both read the same data.
 */
export async function authStageData(params: Params) {
  if (await getSessionUser()) redirect("/today");
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const next = str("next");
  const github = githubConfig();
  // Inside the mini program, a WeChat account bound in 账号与安全 signs in with one tap.
  const wechat = wechatEnabled() && (await isMiniProgramRequest());
  const publicSite = (await deploymentMode()) === "public";
  const maintenance = await currentMaintenance();
  const errorCode = str("error");
  const githubError = errorCode && errorCode in GITHUB_ERRORS ? GITHUB_ERRORS[errorCode as keyof typeof GITHUB_ERRORS] : null;

  // An invite link opens sign-up for its holder, also on a private deployment.
  const invite = str("invite") ?? null;
  const inviteStatus = invite ? await checkInvite(invite) : null;
  const invited = inviteStatus === "active";
  const signupOpen = !maintenance && (invited || (!invite && publicSite));
  const refusal = invite && !invited ? INVITE_REFUSAL[(inviteStatus ?? "missing") as keyof typeof INVITE_REFUSAL] : null;

  // Private deployment: no sign-up at all. Public system: email sign-up, and GitHub per the server's policy.
  const signupNote = !publicSite
    ? "此站点为私人部署，不开放注册。收到邀请链接的，请直接打开那条链接注册；也可以请管理员为你新建账号。已有账号可使用邮箱或已绑定的 GitHub 登录。"
    : github?.signup === "open"
      ? "也可以使用 GitHub 一键注册，首次登录时自动创建账号。"
      : github?.signup === "allowlist"
        ? "GitHub 注册仅对受邀账号开放，其他人请使用邮箱注册。"
        : null;

  const query = (extra: Record<string, string | null | undefined>) => {
    const q = new URLSearchParams();
    if (next) q.set("next", next);
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : "";
  };

  return {
    next,
    expired: str("expired") === "1",
    deleted: str("deleted") === "1",
    github: github ? { label: github.signup === "off" || !publicSite ? "使用 GitHub 登录" : "使用 GitHub 登录 / 注册" } : null,
    githubHref: `/api/auth/github${next ? `?next=${encodeURIComponent(next)}` : ""}`,
    wechat,
    publicSite,
    githubError,
    signupNote,
    /** Sign-up: open (public site or a valid invite), refused (a bad invite) or closed. */
    signupOpen,
    invite: invited ? invite : null,
    refusal,
    /** 维护模式: signing in still works (to read); new accounts wait. */
    maintenance: maintenance ? { message: maintenance.message } : null,
    /** The site sends mail: sign-ups confirm their address first, and a forgotten password resets by email. */
    mail: mailConfigured(),
    loginHref: `/login${query({})}`,
    // Keeps a valid invite when switching back and forth.
    registerHref: `/register${query({ invite: invited ? invite : null })}`,
  };
}

export type AuthStageData = Awaited<ReturnType<typeof authStageData>>;
