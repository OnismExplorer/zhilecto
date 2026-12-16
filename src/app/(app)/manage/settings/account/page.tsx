import type { Metadata } from "next";
import { LogoutButton } from "@/components/shell/logout-button";
import { githubEnabled } from "@/lib/auth/github";
import { currentSessionToken, hashSessionToken, requireUser } from "@/lib/auth/session";
import { system } from "@/lib/db";
import { getGithubLink, GITHUB_ERRORS } from "@/features/auth/github-service";
import { AccountPanel } from "@/features/settings/components/account-panel";
import { DeleteAccount, DisplayNameField, EmailField } from "@/features/settings/components/account-identity";
import { isPlaceholderEmail, pendingEmailChange } from "@/features/auth/email-change";
import { mailConfigured } from "@/lib/mail";
import { wechatEnabled, wechatLinked } from "@/features/auth/wechat";
import { NativeButton } from "@/features/miniprogram/components/native-button";
import { isMiniProgramRequest } from "@/features/miniprogram/server";
import { recentLogins } from "@/lib/auth/login-events";
import { describeDevice } from "@/lib/auth/device";
import { withUser } from "@/lib/db";
import { listSessions } from "@/features/account/sessions";
import { AvatarEditor } from "@/features/account/components/avatar-editor";
import { DeviceList } from "@/features/account/components/device-list";
import { LoginHistory } from "@/features/account/components/login-history";
import { SignOutDevice, SignOutOthers } from "@/features/account/components/device-controls";
import { twoFactorStatus } from "@/features/auth/two-factor";
import { TwoFactorSettings } from "@/features/settings/components/two-factor";

export const metadata: Metadata = { title: "账号与安全" };

/** Who you are and how you sign in: picture, name, password, GitHub, two-step verification, devices, sign-ins, deleting the account. */
export default async function AccountSettingsPage({ searchParams }: PageProps<"/manage/settings/account">) {
  const user = await requireUser();
  const { github: githubParam } = await searchParams;
  const [github, [account], wechat] = await Promise.all([
    getGithubLink(user.id),
    system()<{ hasPassword: boolean }[]>`SELECT password_hash IS NOT NULL AS has_password FROM users WHERE id = ${user.id}`,
    // WeChat sign-in is bound from inside the mini program, the only place it can be used.
    wechatEnabled() ? isMiniProgramRequest().then(async (inside) => (inside ? { linked: await wechatLinked(user.id) } : null)) : null,
  ]);
  const token = await currentSessionToken();
  const [devices, logins, [profile], emailChange, twoFactor] = await Promise.all([
    listSessions(user.id, token ? hashSessionToken(token) : null),
    recentLogins(user.id, 15),
    withUser(user.id, (tx) => tx<{ avatarFrame: string }[]>`SELECT avatar_frame FROM profiles WHERE ${tx.owner()}`),
    pendingEmailChange(user.id),
    twoFactorStatus(user.id),
  ]);
  const others = devices.filter((d) => !d.current).length;
  const code = typeof githubParam === "string" ? githubParam : null;
  const notice =
    code === "linked"
      ? { tone: "success" as const, message: "已绑定 GitHub，之后可以用 GitHub 一键登录。" }
      : code && code in GITHUB_ERRORS
        ? { tone: "error" as const, message: GITHUB_ERRORS[code as keyof typeof GITHUB_ERRORS] }
        : null;
  return (
    <div className="zl-masonry">
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">资料</h2>
        <div className="mt-4">
          <AvatarEditor name={user.displayName} email={user.email} url={user.avatarUrl} frame={profile?.avatarFrame} />
        </div>
        <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="shrink-0 text-ink-3">邮箱</dt>
            <dd className="min-w-0">
              <EmailField
                email={user.email}
                placeholder={isPlaceholderEmail(user.email)}
                hasPassword={account?.hasPassword ?? false}
                mailEnabled={mailConfigured()}
                pending={emailChange && { email: emailChange.email, expiresAt: emailChange.expiresAt.toISOString() }}
              />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="shrink-0 text-ink-3">名称</dt>
            <dd>
              <DisplayNameField initial={user.displayName} />
            </dd>
          </div>
        </dl>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">登录方式</h2>
        <div className="mt-4">
          <AccountPanel hasPassword={account?.hasPassword ?? false} githubEnabled={githubEnabled()} github={github} notice={notice} />
        </div>
        {wechat && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="text-sm">
              <div className="font-medium">微信</div>
              <div className="text-xs text-ink-3">{wechat.linked ? "已绑定，可在小程序中一键登录。" : "绑定后，在小程序中可以一键登录。"}</div>
            </div>
            <NativeButton page="/pages/wechat/index" signIn size="sm">
              {wechat.linked ? "管理绑定" : "绑定微信"}
            </NativeButton>
          </div>
        )}
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">两步验证</h2>
        <div className="mt-4">
          <TwoFactorSettings
            status={{ ...twoFactor, since: twoFactor.since ? twoFactor.since.toISOString() : null }}
            hasPassword={account?.hasPassword ?? false}
            email={user.email}
          />
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="zl-section-title font-semibold">登录设备</h2>
          <SignOutOthers count={others} />
        </div>
        <p className="mt-1 text-xs text-ink-3">登录着这个账号的浏览器与小程序。不认识的设备请立即退出，并修改密码。</p>
        <div className="mt-2">
          <DeviceList devices={devices} action={(d) => (d.current ? null : <SignOutDevice id={d.id} label={describeDevice(d.userAgent, d.wechatAppId).label} />)} />
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">最近登录</h2>
        <p className="mt-1 text-xs text-ink-3">最近 15 次登录与密码错误的尝试，保留半年。</p>
        <div className="mt-2">
          <LoginHistory items={logins} />
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">退出与删除</h2>
        <p className="mt-2 text-xs text-ink-3">退出登录会清除这台设备上的本机草稿与离线题包。</p>
        <div className="mt-4 border-t border-line pt-4">
          <LogoutButton className="text-again hover:bg-again-soft hover:text-again" />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-again/20 bg-again-soft/40 px-4 py-3">
          <div className="text-sm">
            <div className="font-medium text-again">删除账号</div>
            <div className="text-xs text-ink-3">永久删除这个账号与其中的全部内容。</div>
          </div>
          <DeleteAccount hasPassword={account?.hasPassword ?? false} email={user.email} />
        </div>
      </section>
    </div>
  );
}
