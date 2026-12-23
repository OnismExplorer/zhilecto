import "server-only";
import { dbErrorKind, withSystem, type Tx } from "@/lib/db";
import { signupAllowed, type GithubConfig, type GithubProfile } from "@/lib/auth/github";
import { writesClosed } from "@/lib/maintenance";
import { deploymentMode } from "@/features/system/service";

export type GithubOutcome =
  | { ok: true; userId: string; created: boolean; linked: boolean }
  | { ok: false; error: GithubErrorCode };

export type GithubErrorCode =
  | "signup_closed"
  | "email_taken"
  | "already_linked_elsewhere"
  | "account_has_github"
  | "disabled"
  | "maintenance";

/** Messages for /login?error= and /manage/settings/account?github= (no account details leak). */
export const GITHUB_ERRORS: Record<GithubErrorCode | "denied" | "state" | "failed" | "not_configured", string> = {
  signup_closed: "这个 GitHub 账号还没有关联知拾账号，当前站点未开放通过 GitHub 注册。",
  email_taken: "这个 GitHub 邮箱已被一个知拾账号使用。请先用邮箱密码登录，再到「设置」中绑定 GitHub。",
  already_linked_elsewhere: "这个 GitHub 账号已绑定到另一个知拾账号。",
  account_has_github: "当前账号已经绑定了另一个 GitHub 账号，请先解绑。",
  disabled: "该账号已停用。",
  maintenance: "站点维护中，暂时不能注册或绑定 GitHub。已绑定的账号可以照常登录。",
  denied: "你取消了 GitHub 授权。",
  state: "授权请求已过期或来源无效，请重新点击「使用 GitHub 登录」。",
  failed: "暂时无法连接 GitHub，请稍后重试。",
  not_configured: "此站点未配置 GitHub 登录。",
};

function noReplyEmail(p: GithubProfile) {
  return `${p.id}+${p.login}@users.noreply.github.com`.toLowerCase();
}

async function touch(tx: Tx, userId: string, p: GithubProfile) {
  await tx`
    UPDATE oauth_accounts SET login = ${p.login}, email = ${p.email}, last_login_at = ${tx.now}
    WHERE provider = 'github' AND provider_user_id = ${p.id}`;
  if (p.avatarUrl) await tx`UPDATE users SET avatar_url = ${p.avatarUrl} WHERE id = ${userId}`;
}

/**
 * Resolves a verified GitHub identity to a Zhilecto account:
 *  - a linked identity signs in to its account;
 *  - "link" attaches the identity to the signed-in account;
 *  - otherwise a new password-less account is created when sign-up is allowed.
 * Accounts are never merged by email automatically (that would let a GitHub email take over
 * an existing password account); the owner links GitHub from settings instead.
 */
export async function resolveGithubIdentity(
  cfg: GithubConfig,
  p: GithubProfile,
  intent: "login" | "link",
  currentUserId: string | null,
): Promise<GithubOutcome> {
  const publicSignup = await deploymentMode() === "public";
  const closed = !!(await writesClosed(currentUserId));
  try {
    return await withSystem(async (tx): Promise<GithubOutcome> => {
      const [linked] = await tx<{ userId: string; disabledAt: Date | null }[]>`
        SELECT o.user_id, u.disabled_at FROM oauth_accounts o JOIN users u ON u.id = o.user_id
        WHERE o.provider = 'github' AND o.provider_user_id = ${p.id}`;
      if (linked) {
        if (intent === "link" && currentUserId && linked.userId !== currentUserId) return { ok: false, error: "already_linked_elsewhere" };
        if (linked.disabledAt) return { ok: false, error: "disabled" };
        await touch(tx, linked.userId, p);
        return { ok: true, userId: linked.userId, created: false, linked: false };
      }

      if (closed) return { ok: false, error: "maintenance" };
      if (intent === "link" && currentUserId) {
        const [has] = await tx`SELECT 1 FROM oauth_accounts WHERE user_id = ${currentUserId} AND provider = 'github'`;
        if (has) return { ok: false, error: "account_has_github" };
        await tx`
          INSERT INTO oauth_accounts (user_id, provider, provider_user_id, login, email, created_at, last_login_at)
          VALUES (${currentUserId}, 'github', ${p.id}, ${p.login}, ${p.email}, ${tx.now}, ${tx.now})`;
        if (p.avatarUrl) await tx`UPDATE users SET avatar_url = COALESCE(avatar_url, ${p.avatarUrl}) WHERE id = ${currentUserId}`;
        return { ok: true, userId: currentUserId, created: false, linked: true };
      }

      if (!publicSignup || !signupAllowed(cfg, p.login)) return { ok: false, error: "signup_closed" };
      const email = p.email ?? noReplyEmail(p);
      const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${email}`;
      if (taken) return { ok: false, error: "email_taken" };
      const displayName = (p.name ?? p.login).slice(0, 50);
      const [user] = await tx<{ id: string }[]>`
        INSERT INTO users (email, password_hash, display_name, avatar_url)
        VALUES (${email}, NULL, ${displayName}, ${p.avatarUrl}) RETURNING id`;
      await tx`
        INSERT INTO oauth_accounts (user_id, provider, provider_user_id, login, email, created_at, last_login_at)
        VALUES (${user.id}, 'github', ${p.id}, ${p.login}, ${p.email}, ${tx.now}, ${tx.now})`;
      return { ok: true, userId: user.id, created: true, linked: true };
    });
  } catch (err) {
    // Two concurrent callbacks for the same identity: the loser simply signs in on retry.
    if (dbErrorKind(err) === "unique") return { ok: false, error: "already_linked_elsewhere" };
    throw err;
  }
}

export type LinkedGithub = { login: string | null; email: string | null; createdAt: Date };

export async function getGithubLink(userId: string): Promise<LinkedGithub | null> {
  const [row] = await withSystem((tx) => tx<LinkedGithub[]>`
    SELECT login, email, created_at FROM oauth_accounts WHERE user_id = ${userId} AND provider = 'github'`);
  return row ?? null;
}
