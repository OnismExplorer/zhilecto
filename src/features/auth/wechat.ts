import "server-only";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { issueSession } from "@/lib/auth/session";
import { dbErrorKind, system, withSystem } from "@/lib/db";

export const wechatCode = z.string().trim().min(1).max(256);

function config() {
  const appId = process.env.WECHAT_MINI_APP_ID?.trim();
  const secret = process.env.WECHAT_MINI_APP_SECRET?.trim();
  return appId && /^wx[0-9a-f]{16}$/i.test(appId) && secret ? { appId, secret } : null;
}

export const wechatEnabled = () => config() !== null;

async function exchangeCode(code: string) {
  const settings = config();
  if (!settings) throw new ActionFailure("NOT_FOUND", "此站点未启用微信登录。");
  const url = new URL("https://api.weixin.qq.com/sns/jscode2session");
  url.search = new URLSearchParams({
    appid: settings.appId,
    secret: settings.secret,
    js_code: code,
    grant_type: "authorization_code",
  }).toString();
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!response?.ok) throw new ActionFailure("ERROR", "暂时无法验证微信身份，请稍后重试。");
  const result = z.object({ openid: z.string().min(1).max(128).optional(), errcode: z.number().optional() })
    .safeParse(await response.json().catch(() => null));
  if (!result.success || !result.data.openid || result.data.errcode) {
    if (result.success && [40029, 40163].includes(result.data.errcode ?? 0)) {
      throw new ActionFailure("VALIDATION", "微信登录凭证已失效，请重试。");
    }
    throw new ActionFailure("ERROR", "暂时无法验证微信身份，请稍后重试。");
  }
  return { appId: settings.appId, openId: result.data.openid };
}

export async function signInWithWechat(code: string) {
  const { appId, openId } = await exchangeCode(code);
  return withSystem(async (tx) => {
    const [row] = await tx<{ userId: string }[]>`
      SELECT w.user_id FROM wechat_accounts w JOIN users u ON u.id = w.user_id
      WHERE w.app_id = ${appId} AND w.open_id = ${openId} AND u.disabled_at IS NULL${tx.forUpdate("w")}`;
    if (!row) throw new ActionFailure("FORBIDDEN", "这个微信还没有绑定知拾账号。请先用邮箱登录，在「账号与安全」中绑定微信。");
    return { ...await issueSession(row.userId, tx, appId, "wechat"), userId: row.userId };
  });
}

export async function wechatLinked(userId: string) {
  const settings = config();
  if (!settings) return false;
  const [row] = await system()`SELECT 1 FROM wechat_accounts WHERE user_id = ${userId} AND app_id = ${settings.appId}`;
  return Boolean(row);
}

export async function linkWechat(userId: string, code: string) {
  const { appId, openId } = await exchangeCode(code);
  try {
    await withSystem(async (tx) => {
      const [link] = await tx<{ openId: string }[]>`
        SELECT open_id FROM wechat_accounts WHERE app_id = ${appId} AND user_id = ${userId}`;
      if (link?.openId === openId) return;
      if (link) throw new ActionFailure("CONFLICT", "当前账号已绑定另一个微信，请先解绑。");
      await tx`INSERT INTO wechat_accounts (app_id, open_id, user_id) VALUES (${appId}, ${openId}, ${userId})`;
    });
  } catch (error) {
    if (dbErrorKind(error) === "unique") throw new ActionFailure("CONFLICT", "该微信或知拾账号已经绑定。");
    throw error;
  }
}

export async function unlinkWechat(userId: string) {
  const settings = config();
  if (!settings) throw new ActionFailure("NOT_FOUND", "此站点未启用微信登录。");
  await withSystem(async (tx) => {
    await tx`DELETE FROM wechat_accounts WHERE app_id = ${settings.appId} AND user_id = ${userId}`;
    await tx`DELETE FROM auth_sessions WHERE user_id = ${userId} AND wechat_app_id = ${settings.appId}`;
  });
}
