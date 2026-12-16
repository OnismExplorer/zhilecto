import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * GitHub OAuth (authorization code + PKCE). Configuration:
 *   GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET   OAuth App credentials (feature is off without them)
 *   GITHUB_SIGNUP=open|allowlist|off          who may create an account by signing in (default open)
 *   GITHUB_ALLOWED_LOGINS=alice,bob           GitHub logins allowed when GITHUB_SIGNUP=allowlist
 *   APP_URL=https://zhilecto.example.com      public origin used for the callback URL
 *   GITHUB_OAUTH_URL / GITHUB_API_URL         overrides for GitHub Enterprise or tests
 */
export const OAUTH_COOKIE = "zl_oauth";
export const OAUTH_COOKIE_MAX_AGE = 10 * 60;

export type SignupMode = "open" | "allowlist" | "off";

export function githubConfig() {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const mode = (process.env.GITHUB_SIGNUP?.trim().toLowerCase() || "open") as SignupMode;
  return {
    clientId,
    clientSecret,
    signup: (["open", "allowlist", "off"] as const).includes(mode) ? mode : "off",
    allowed: new Set(
      (process.env.GITHUB_ALLOWED_LOGINS ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
    oauthUrl: (process.env.GITHUB_OAUTH_URL || "https://github.com").replace(/\/$/, ""),
    apiUrl: (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, ""),
  };
}

export type GithubConfig = NonNullable<ReturnType<typeof githubConfig>>;

export function githubEnabled() {
  return githubConfig() !== null;
}

/** Public sign-up through GitHub is possible for this login. */
export function signupAllowed(cfg: GithubConfig, login: string) {
  if (cfg.signup === "open") return true;
  if (cfg.signup === "allowlist") return cfg.allowed.has(login.toLowerCase());
  return false;
}

export function appOrigin(request: Request) {
  const configured = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

export type OAuthIntent = "login" | "link";
export type OAuthCookie = { state: string; verifier: string; intent: OAuthIntent; next: string };

export function newOAuthCookie(intent: OAuthIntent, next: string): OAuthCookie {
  return { state: randomBytes(24).toString("base64url"), verifier: randomBytes(48).toString("base64url"), intent, next };
}

export function parseOAuthCookie(raw: string | undefined): OAuthCookie | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<OAuthCookie>;
    if (typeof v.state !== "string" || typeof v.verifier !== "string" || typeof v.next !== "string") return null;
    if (v.intent !== "login" && v.intent !== "link") return null;
    return v as OAuthCookie;
  } catch {
    return null;
  }
}

export function stateMatches(expected: string, actual: string | null) {
  if (!actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function authorizeUrl(cfg: GithubConfig, origin: string, c: OAuthCookie) {
  const u = new URL(`${cfg.oauthUrl}/login/oauth/authorize`);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", `${origin}/api/auth/github/callback`);
  u.searchParams.set("scope", "read:user user:email");
  u.searchParams.set("state", c.state);
  u.searchParams.set("code_challenge", createHash("sha256").update(c.verifier).digest("base64url"));
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("allow_signup", "true");
  return u.toString();
}

export type GithubProfile = {
  id: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  /** Primary verified email, or null when GitHub did not share one. */
  email: string | null;
};

class GithubError extends Error {}

async function getJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new GithubError(`GitHub ${new URL(url).pathname} returned ${res.status}`);
  return (await res.json()) as T;
}

/** Exchanges the authorization code and loads the account profile and verified email. */
export async function fetchGithubProfile(cfg: GithubConfig, origin: string, code: string, verifier: string): Promise<GithubProfile> {
  const token = await getJson<{ access_token?: string; error?: string }>(`${cfg.oauthUrl}/login/oauth/access_token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      redirect_uri: `${origin}/api/auth/github/callback`,
      code_verifier: verifier,
    }),
  });
  if (!token.access_token) throw new GithubError(`token exchange failed: ${token.error ?? "no token"}`);
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token.access_token}`,
    "User-Agent": "zhilecto",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const user = await getJson<{ id: number | string; login: string; name?: string | null; avatar_url?: string | null }>(
    `${cfg.apiUrl}/user`,
    { headers },
  );
  let email: string | null = null;
  try {
    const emails = await getJson<{ email: string; primary: boolean; verified: boolean }[]>(`${cfg.apiUrl}/user/emails`, { headers });
    email = (emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified))?.email ?? null;
  } catch {
    // Without the user:email grant we fall back to GitHub's no-reply address.
  }
  const avatar = user.avatar_url && /^https:\/\//.test(user.avatar_url) ? user.avatar_url.slice(0, 500) : null;
  return { id: String(user.id), login: user.login, name: user.name?.trim() || null, avatarUrl: avatar, email: email?.toLowerCase() ?? null };
}

export const isGithubError = (e: unknown) => e instanceof GithubError || (e instanceof Error && e.name === "TimeoutError");
