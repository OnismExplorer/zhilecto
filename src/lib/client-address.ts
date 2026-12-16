import "server-only";
import { headers } from "next/headers";

/** Best-effort client address for throttling (first X-Forwarded-For hop when behind a proxy). */
export async function clientAddress() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
