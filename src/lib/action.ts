import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { dbErrorKind } from "@/lib/db";
import type { ActionResult } from "@/lib/result";
import { assertWritable } from "@/lib/maintenance";
import { publishChange } from "@/lib/realtime";

import { ActionFailure } from "./action-failure";
export { ActionFailure } from "./action-failure";

/** Formats Zod issues as { "field.path": "message" } (first message per field). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Wraps a server action body: re-checks the session (never trusts the page), converts
 * validation and known database errors into typed results, and never reports success
 * for a write that failed. Unless `readOnly`, it is refused during maintenance; a `readOnly` action
 * that does save something small and frequent (an exam's autosave) calls assertWritable() itself.
 */
export async function authed<T>(
  fn: (user: SessionUser) => Promise<T>,
  { readOnly = false }: { readOnly?: boolean } = {},
): Promise<ActionResult<T>> {
  try {
    const user = await getSessionUser();
    if (!user) return { ok: false, code: "UNAUTHENTICATED", message: "登录已过期，请重新登录。你的本机草稿会保留。" };
    if (!readOnly) await assertWritable(user.id);
    const data = await fn(user);
    // Other open pages of this account (any device) refresh their data after a write.
    if (!readOnly) await publishChange(user.id);
    return { ok: true, data };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionFailure) return { ok: false, code: err.code, message: err.message, ...err.extra };
    if (err instanceof z.ZodError) {
      return { ok: false, code: "VALIDATION", message: "请检查标记的字段。", fieldErrors: fieldErrors(err) };
    }
    const kind = dbErrorKind(err);
    if (kind === "unique") return { ok: false, code: "CONFLICT", message: "存在重复的数据，请检查名称或标识。" };
    if (kind === "check" || kind === "not_null") return { ok: false, code: "VALIDATION", message: "内容超出了允许的长度或格式。" };
    if (kind === "foreign_key" || kind === "forbidden") return { ok: false, code: "NOT_FOUND", message: "关联的内容不存在或无权访问。" };
    console.error("[action] unexpected error", err);
    return { ok: false, code: "ERROR", message: "服务器暂时无法完成操作，请稍后重试。" };
  }
}
