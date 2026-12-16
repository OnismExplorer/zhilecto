import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, cspHeaderName, strictTransport } from "@/lib/security-headers";

/**
 * In front of every page (not static files or API routes):
 *  - a Content Security Policy with a fresh nonce per request (lib/security-headers). Next.js
 *    reads the nonce from the request's policy and puts it on its own scripts; every page is
 *    rendered per request (the root layout reads the theme cookie), so each one gets its nonce.
 *  - HSTS when the site is served over HTTPS.
 *  - the requested path in a request header (set here, never taken from the browser), so a page
 *    that needs signing in sends the visitor back to it afterwards.
 *  - for /admin: a request without a session cookie goes to the sign-in page at once, without
 *    touching the database. That proves nothing about the session or the role; every /admin page
 *    and action checks both (features/admin/guard).
 */
// Same name as SESSION_COOKIE in lib/auth/session (Proxy does not load server modules).
const SESSION_COOKIE = "zl_session";
// Same name as PATH_HEADER in lib/auth/session.
const PATH_HEADER = "x-zl-path";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if ((pathname === "/admin" || pathname.startsWith("/admin/")) && !request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }

  const nonce = btoa(crypto.randomUUID());
  const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  const policy = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development", https });
  const header = cspHeaderName();
  const requestHeaders = new Headers(request.headers);
  // The page asked for, so signing in can come back to it (lib/auth/session requireUser).
  requestHeaders.set(PATH_HEADER, pathname + search);
  if (policy && header) {
    requestHeaders.set("x-nonce", nonce);
    // Next.js takes the nonce for its scripts from the request's policy (only the enforced header).
    requestHeaders.set("Content-Security-Policy", policy);
  }
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (policy && header) response.headers.set(header, policy);
  if (https) response.headers.set("Strict-Transport-Security", strictTransport());
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API routes answer JSON or files (attachments set their own sandbox policy),
      // and static files — among them the code runners, which evaluate code in their own worker
      // under their own (absent) policy — are left alone.
      source: "/((?!api/|_next/static|_next/image|.*\\.[a-z0-9]+$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
