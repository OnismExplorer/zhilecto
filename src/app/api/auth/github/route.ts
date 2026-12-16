import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appOrigin, authorizeUrl, githubConfig, newOAuthCookie, OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE } from "@/lib/auth/github";
import { getSessionUser } from "@/lib/auth/session";
import { safeNext } from "@/lib/safe-next";

/** Starts GitHub sign-in (`?intent=login`, default) or linking to the signed-in account (`?intent=link`). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const cfg = githubConfig();
  if (!cfg) return NextResponse.redirect(new URL("/login?error=not_configured", appOrigin(request)));
  const intent = url.searchParams.get("intent") === "link" ? "link" : "login";
  if (intent === "link" && !(await getSessionUser())) {
    return NextResponse.redirect(new URL("/login?next=/manage/settings/account", appOrigin(request)));
  }
  const origin = appOrigin(request);
  const state = newOAuthCookie(intent, safeNext(url.searchParams.get("next") ?? undefined, intent === "link" ? "/manage/settings/account" : "/today"));
  (await cookies()).set(OAUTH_COOKIE, JSON.stringify(state), {
    httpOnly: true,
    // Lax: the cookie must come back on GitHub's top-level redirect to the callback.
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/auth/github",
    maxAge: OAUTH_COOKIE_MAX_AGE,
  });
  return NextResponse.redirect(authorizeUrl(cfg, origin, state));
}
