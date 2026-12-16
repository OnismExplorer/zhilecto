import { describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { createInvite, checkInvite } from "@/features/admin/invites";
import {
  confirmPendingSignup,
  createPasswordReset,
  createPendingSignup,
  hasPendingSignup,
  peekPasswordReset,
  peekPendingSignup,
  redeemPasswordReset,
  renewPendingSignup,
  RESET_TTL_MS,
} from "@/features/auth/recovery";
import { allowMail, recordMail } from "@/features/auth/throttle";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const publicSite = () => withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='public' WHERE id=1`);
const emailOf = async (id: string) => (await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${id}`))[0].email;
const signup = (email: string, extra: Partial<{ password: string; name: string; invite: string | null; next: string | null }> = {}) =>
  createPendingSignup({ email, password: "password1", name: "", invite: null, next: null, ...extra });

describe("password reset by email", () => {
  it("sets the new password once, signs every device out and spends the link", async () => {
    const u = await createUser();
    await withAdmin((tx) => tx`INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES (${u}, 'old-session', ${new Date(Date.now() + 86400_000)})`);
    await withAdmin((tx) => tx`UPDATE users SET must_change_password = ${true} WHERE id = ${u}`);
    const email = await emailOf(u);

    const reset = await createPasswordReset(email.toUpperCase());
    expect(reset).toMatchObject({ userId: u, email });
    expect(await peekPasswordReset(reset!.token)).toEqual({ email });
    // Looking at the page twice spends nothing.
    expect(await peekPasswordReset(reset!.token)).toEqual({ email });

    expect(await redeemPasswordReset(reset!.token, "a new password")).toBe(u);
    const [row] = await withAdmin((tx) => tx<{ passwordHash: string; mustChangePassword: boolean }[]>`SELECT password_hash, must_change_password FROM users WHERE id = ${u}`);
    expect(await verifyPassword("a new password", row.passwordHash)).toBe(true);
    expect(Boolean(row.mustChangePassword)).toBe(false);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM auth_sessions WHERE user_id = ${u}`)).toHaveLength(0);

    expect(await redeemPasswordReset(reset!.token, "another one")).toBeNull();
    expect(await peekPasswordReset(reset!.token)).toBeNull();
  });

  it("has no link for unknown or disabled accounts, and a new request replaces the old link", async () => {
    expect(await createPasswordReset("nobody@test.local")).toBeNull();
    const u = await createUser();
    const email = await emailOf(u);
    const first = await createPasswordReset(email);
    const second = await createPasswordReset(email);
    expect(await peekPasswordReset(first!.token)).toBeNull();
    expect(await redeemPasswordReset(first!.token, "password1")).toBeNull();
    expect(await peekPasswordReset(second!.token)).toEqual({ email });

    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${u}`);
    expect(await peekPasswordReset(second!.token)).toBeNull();
    expect(await redeemPasswordReset(second!.token, "password1")).toBeNull();
    expect(await createPasswordReset(email)).toBeNull();
  });

  it("refuses expired and malformed links, and stores only a hash", async () => {
    const u = await createUser();
    const reset = await createPasswordReset(await emailOf(u));
    expect(JSON.stringify(await withAdmin((tx) => tx`SELECT * FROM password_resets`))).not.toContain(reset!.token);
    await withAdmin((tx) => tx`UPDATE password_resets SET expires_at = ${new Date(Date.now() - RESET_TTL_MS)}`);
    expect(await peekPasswordReset(reset!.token)).toBeNull();
    expect(await redeemPasswordReset(reset!.token, "password1")).toBeNull();
    expect(await redeemPasswordReset("short", "password1")).toBeNull();
    expect(await peekPasswordReset("A".repeat(43))).toBeNull();
  });
});

describe("sign-up confirmed by email", () => {
  it("creates the account only when the link is confirmed, with the password chosen at sign-up", async () => {
    await publicSite();
    const pending = await signup("New@Test.local", { password: "chosen pass", name: "小林", next: "/questions" });
    expect(pending?.email).toBe("new@test.local");
    expect(await withAdmin((tx) => tx`SELECT 1 FROM users WHERE email = 'new@test.local'`)).toHaveLength(0);
    expect(await hasPendingSignup("NEW@test.local")).toBe(true);
    expect(await peekPendingSignup(pending!.token)).toEqual({ email: "new@test.local", name: "小林" });

    const done = await confirmPendingSignup(pending!.token);
    expect(done).toMatchObject({ ok: true, invited: false, next: "/questions" });
    const [user] = await withAdmin((tx) => tx<{ id: string; displayName: string; passwordHash: string }[]>`SELECT id, display_name, password_hash FROM users WHERE email = 'new@test.local'`);
    expect(done.ok && done.userId).toBe(user.id);
    expect(user.displayName).toBe("小林");
    expect(await verifyPassword("chosen pass", user.passwordHash)).toBe(true);

    // Spent, and nothing more is waiting for the address.
    expect(await confirmPendingSignup(pending!.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await hasPendingSignup("new@test.local")).toBe(false);
    // The address now has an account: no second sign-up.
    expect(await signup("new@test.local")).toBeNull();
  });

  it("lets the owner of an address win over someone who typed it first", async () => {
    await publicSite();
    const squatter = await signup("owner@test.local", { password: "squatter-pass" });
    const owner = await signup("owner@test.local", { password: "owner-pass" });
    // Only the owner can open the link that reached the inbox; the other sign-up is dropped.
    const done = await confirmPendingSignup(owner!.token);
    expect(done.ok).toBe(true);
    const [user] = await withAdmin((tx) => tx<{ passwordHash: string }[]>`SELECT password_hash FROM users WHERE email = 'owner@test.local'`);
    expect(await verifyPassword("owner-pass", user.passwordHash)).toBe(true);
    expect(await confirmPendingSignup(squatter!.token)).toEqual({ ok: false, reason: "invalid" });
  });

  it("resends with a new link that replaces the old one", async () => {
    await publicSite();
    const pending = await signup("resend@test.local");
    const renewed = await renewPendingSignup(pending!.id);
    expect(renewed?.email).toBe("resend@test.local");
    expect(await peekPendingSignup(pending!.token)).toBeNull();
    expect((await confirmPendingSignup(renewed!.token)).ok).toBe(true);
    expect(await renewPendingSignup(pending!.id)).toBeNull();
    expect(await renewPendingSignup("../not an id")).toBeNull();
  });

  it("follows the site's sign-up rules: closed on a private site, open with an invite (spent on confirmation)", async () => {
    await expect(signup("closed@test.local")).rejects.toMatchObject({ code: "FORBIDDEN" });

    const admin = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
    const { token: invite } = await createInvite(admin, { maxUses: 1, days: 7 });
    const pending = await signup("invited@test.local", { invite });
    expect(await checkInvite(invite)).toBe("active");
    expect(await confirmPendingSignup(pending!.token)).toMatchObject({ ok: true, invited: true });
    expect(await checkInvite(invite)).toBe("used");
    await expect(signup("late@test.local", { invite })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Switched to private after signing up: the link no longer opens an account.
    await publicSite();
    const waiting = await signup("switch@test.local");
    await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='private' WHERE id=1`);
    await expect(confirmPendingSignup(waiting!.token)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses expired links and stores neither the link nor the password", async () => {
    await publicSite();
    const pending = await signup("expired@test.local", { password: "plain-secret" });
    const stored = JSON.stringify(await withAdmin((tx) => tx`SELECT * FROM pending_signups`));
    expect(stored).not.toContain(pending!.token);
    expect(stored).not.toContain("plain-secret");
    await withAdmin((tx) => tx`UPDATE pending_signups SET expires_at = ${new Date(Date.now() - 1000)}`);
    expect(await peekPendingSignup(pending!.token)).toBeNull();
    expect(await confirmPendingSignup(pending!.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await hasPendingSignup("expired@test.local")).toBe(false);
  });
});

describe("mail throttle", () => {
  it("allows three messages per address and ten per client in ten minutes", async () => {
    for (let i = 0; i < 3; i++) {
      expect(await allowMail("reset", "a@test.local", "1.1.1.1")).toBe(true);
      await recordMail("reset", "A@test.local", "1.1.1.1");
    }
    expect(await allowMail("reset", "a@test.local", "2.2.2.2")).toBe(false);
    // Kinds are counted apart.
    expect(await allowMail("signup", "a@test.local", "1.1.1.1")).toBe(true);
    for (let i = 0; i < 7; i++) await recordMail("reset", `n${i}@test.local`, "1.1.1.1");
    expect(await allowMail("reset", "fresh@test.local", "1.1.1.1")).toBe(false);
    expect(await allowMail("reset", "fresh@test.local", "3.3.3.3")).toBe(true);
  });
});
