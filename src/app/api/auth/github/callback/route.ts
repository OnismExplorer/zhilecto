import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  appOrigin,
  fetchGithubProfile,
  githubConfig,
  isGithubError,
  OAUTH_COOKIE,
  parseOAuthCookie,
  stateMatches,
} from "@/lib/auth/github";
import { createSession, getSessionUser } from "@/lib/auth/session";
import { resolveGithubIdentity } from "@/features/auth/github-service";
import { beginSecondStep } from "@/features/auth/second-step";
import { totpEnabled } from "@/features/auth/two-factor";

/** GitHub redirects here after the user approves (or denies) the authorization. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = appOrigin(request);
  const jar = await cookies();
  const saved = parseOAuthCookie(jar.get(OAUTH_COOKIE)?.value);
  jar.delete({ name: OAUTH_COOKIE, path: "/api/auth/github" });
  const back = (intent: "login" | "link" | undefined, error: string) =>
    NextResponse.redirect(new URL(intent === "link" ? `/manage/settings/account?github=${error}` : `/login?error=${error}`, origin));

  const cfg = githubConfig();
  // Without our cookie the flow did not start here: report on the page the visitor can see.
  const intent = saved?.intent ?? ((await getSessionUser()) ? "link" : "login");
  if (!cfg) return back(intent, "not_configured");
  if (!saved || !stateMatches(saved.state, url.searchParams.get("state"))) return back(intent, "state");
  if (url.searchParams.get("error")) return back(saved.intent, "denied");
  const code = url.searchParams.get("code");
  if (!code) return back(saved.intent, "state");

  let profile;
  try {
    profile = await fetchGithubProfile(cfg, origin, code, saved.verifier);
  } catch (err) {
    if (!isGithubError(err)) throw err;
    console.error("[github] sign-in failed:", err instanceof Error ? err.message : err);
    return back(saved.intent, "failed");
  }

  const current = saved.intent === "link" ? await getSessionUser() : null;
  if (saved.intent === "link" && !current) return NextResponse.redirect(new URL("/login?expired=1", origin));
  const outcome = await resolveGithubIdentity(cfg, profile, saved.intent, current?.id ?? null);
  if (!outcome.ok) return back(saved.intent, outcome.error);
  if (saved.intent === "link") return NextResponse.redirect(new URL("/manage/settings/account?github=linked", origin));
  // Accounts with two-step verification still owe their code.
  if (!outcome.created && (await totpEnabled(outcome.userId))) {
    return NextResponse.redirect(new URL(await beginSecondStep(outcome.userId, "github", saved.next), origin));
  }
  await createSession(outcome.userId, "github");
  return NextResponse.redirect(new URL(outcome.created ? "/today?welcome=github" : saved.next, origin));
}
