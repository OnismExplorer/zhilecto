import "server-only";
import { cookies } from "next/headers";
import { cookieSecure } from "@/lib/auth/session";
import { CHALLENGE_TTL_MS, createLoginChallenge, type ChallengeMethod } from "./two-factor";

/**
 * The browser's side of a sign-in waiting for its two-step code: the challenge token in a
 * short-lived, HTTP-only cookie (only /login/verify reads it), so the token never shows in a URL.
 */
export const CHALLENGE_COOKIE = "zl_2fa";
export const VERIFY_PATH = "/login/verify";

/** Starts the second step; returns where to send the browser. */
export async function beginSecondStep(userId: string, method: ChallengeMethod, next: string | null) {
  const token = await createLoginChallenge(userId, method, next);
  (await cookies()).set(CHALLENGE_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(),
    path: "/",
    maxAge: Math.floor(CHALLENGE_TTL_MS / 1000),
  });
  return VERIFY_PATH;
}

export async function challengeToken() {
  return (await cookies()).get(CHALLENGE_COOKIE)?.value;
}

export async function clearChallengeCookie() {
  (await cookies()).delete(CHALLENGE_COOKIE);
}
