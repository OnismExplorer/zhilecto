import "server-only";
import { headers } from "next/headers";
import { z } from "zod";
import { DUMMY_HASH, verifyPassword } from "@/lib/auth/password";
import { system } from "@/lib/db";
import { recordLogin } from "@/lib/auth/login-events";
import { allowLoginAttempt, recordLoginFailure, resetLoginFailures } from "./throttle";

export const credentialsInput = z.object({
  email: z.string().trim().toLowerCase().max(320).email("请输入有效的邮箱地址"),
  password: z.string().min(1, "请输入密码").max(200),
});

export async function loginClientAddress() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function checkCredentials({ email, password }: z.output<typeof credentialsInput>) {
  const client = await loginClientAddress();
  if (!(await allowLoginAttempt(email, client))) {
    return { ok: false as const, limited: true, message: "尝试次数过多，请 10 分钟后再试。" };
  }

  const [user] = await system()<{ id: string; passwordHash: string | null }[]>`
    SELECT id, password_hash FROM users WHERE lower(email) = ${email} AND disabled_at IS NULL`;
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user?.passwordHash || !ok) {
    await recordLoginFailure(email, client);
    if (user?.passwordHash) await recordLogin(user.id, "miniprogram", false);
    return { ok: false as const, limited: false, message: "邮箱或密码不正确。" };
  }
  await resetLoginFailures(email);
  return { ok: true as const, userId: user.id };
}
