/**
 * The name other people see for an account: its 昵称, or else a neutral stand-in — never a part
 * of the email address (which would tell others how to reach the person).
 */
export function publicName(u: { displayName: string | null }, fallback: string) {
  return u.displayName?.trim() || fallback;
}
