import "server-only";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { MAINTENANCE_REFUSAL, writesClosed } from "@/lib/maintenance";

export const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export function jsonError(status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, code, message, ...extra }, { status, headers: PRIVATE_HEADERS });
}

/** Rejects cross-site state-changing requests (defence in depth on top of SameSite cookies). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function routeUser() {
  return getSessionUser();
}

/** The answer to a write while the site is under maintenance (维护模式), or null when it may go on. */
export async function refuseWrite(userId: string) {
  return (await writesClosed(userId)) ? jsonError(503, "MAINTENANCE", MAINTENANCE_REFUSAL) : null;
}

export function attachmentName(base: string, ext: string) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const name = `${base}-${stamp}.${ext}`;
  return `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
