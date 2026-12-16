/**
 * Server start-up hook (Next.js instrumentation). Study reminders are checked every five minutes
 * by calling the app's own cron route; the per-process secret keeps the route private. Set
 * REMINDERS_DISABLED=1 to turn this off (e.g. when an external scheduler calls the route with
 * CRON_SECRET instead).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.REMINDERS_DISABLED === "1") return;
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
  process.env.ZL_INTERNAL_CRON_SECRET = secret;
  const port = process.env.PORT ?? "3000";
  const tick = () =>
    fetch(`http://127.0.0.1:${port}/api/cron/reminders`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch(() => {});
  setTimeout(tick, 45_000).unref?.();
  setInterval(tick, 5 * 60_000).unref?.();
}

/**
 * Errors caught while answering a request go to the error log (管理后台 → 错误日志) as well as the
 * console. The digest is the 错误编号 the error page shows, so a report from a user can be found.
 */
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath: string; routeType: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const error = err instanceof Error ? err : new Error(String(err));
  const digest = typeof err === "object" && err !== null && "digest" in err && typeof err.digest === "string" ? err.digest : null;
  // Expected control flow (redirect(), notFound()) is not an error.
  if (digest && /^NEXT_(REDIRECT|HTTP_ERROR_FALLBACK|NOT_FOUND)/.test(digest)) return;
  const { recordError } = await import("./lib/error-log");
  await recordError({
    kind: "server",
    digest,
    message: `${error.name}: ${error.message}`,
    detail: error.stack ?? null,
    path: request.path,
    method: request.method,
    route: `${context.routeType} ${context.routePath}`,
  });
}
