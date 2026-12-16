import { describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import {
  cancelEmailChange,
  confirmEmailChange,
  isPlaceholderEmail,
  peekEmailChange,
  pendingEmailChange,
  requestEmailChange,
} from "@/features/auth/email-change";
import { createPasswordReset, createPendingSignup, peekPasswordReset } from "@/features/auth/recovery";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const emailOf = async (id: string) => (await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${id}`))[0].email;

describe("changing the account's email", () => {
  it("takes effect only from the link sent to the new address, once", async () => {
    const u = await createUser();
    const before = await emailOf(u);
    const reset = await createPasswordReset(before);

    const change = await requestEmailChange(u, "  New.Address@Example.com ");
    expect(change.email).toBe("new.address@example.com");
    // Nothing changes until the link is used; the page only shows what it would do.
    expect(await emailOf(u)).toBe(before);
    expect(await pendingEmailChange(u)).toMatchObject({ email: "new.address@example.com" });
    expect(await peekEmailChange(change.token)).toEqual({ from: before, to: "new.address@example.com" });
    expect(await peekEmailChange(change.token)).not.toBeNull();

    expect(await confirmEmailChange(change.token)).toEqual({ ok: true, userId: u, from: before, to: "new.address@example.com" });
    expect(await emailOf(u)).toBe("new.address@example.com");
    expect(await pendingEmailChange(u)).toBeNull();
    // Spent; and a reset link mailed to the old address no longer works.
    expect(await confirmEmailChange(change.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await peekEmailChange(change.token)).toBeNull();
    expect(await peekPasswordReset(reset!.token)).toBeNull();
  });

  it("refuses the current address and another account's", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await expect(requestEmailChange(u, (await emailOf(u)).toUpperCase())).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(requestEmailChange(u, await emailOf(other))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await pendingEmailChange(u)).toBeNull();
  });

  it("keeps one change per account: asking again or cancelling voids the earlier link", async () => {
    const u = await createUser();
    const first = await requestEmailChange(u, "first@example.com");
    const second = await requestEmailChange(u, "second@example.com");
    expect(await peekEmailChange(first.token)).toBeNull();
    expect(await confirmEmailChange(first.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await pendingEmailChange(u)).toMatchObject({ email: "second@example.com" });

    await cancelEmailChange(u);
    expect(await pendingEmailChange(u)).toBeNull();
    expect(await confirmEmailChange(second.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await withAdmin((tx) => tx`SELECT 1 FROM email_changes`)).toHaveLength(0);
  });

  it("refuses an expired link, and a garbled one without touching the database", async () => {
    const u = await createUser();
    const change = await requestEmailChange(u, "late@example.com");
    await withAdmin((tx) => tx`UPDATE email_changes SET expires_at = ${new Date(Date.now() - 1000)}`);
    expect(await peekEmailChange(change.token)).toBeNull();
    expect(await pendingEmailChange(u)).toBeNull();
    expect(await confirmEmailChange(change.token)).toEqual({ ok: false, reason: "invalid" });
    expect(await confirmEmailChange("not a token")).toEqual({ ok: false, reason: "invalid" });
    expect(await emailOf(u)).not.toBe("late@example.com");
  });

  it("does not take an address someone registered meanwhile, and drops sign-ups waiting for it", async () => {
    const u = await createUser();
    const v = await createUser("v");
    const change = await requestEmailChange(u, "contested@example.com");
    await withAdmin((tx) => tx`UPDATE users SET email = 'Contested@example.com' WHERE id = ${v}`);
    expect(await confirmEmailChange(change.token)).toEqual({ ok: false, reason: "taken" });
    expect(await emailOf(u)).not.toBe("contested@example.com");

    // A sign-up that was waiting for the new address cannot later create a second account with it.
    await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode='public' WHERE id=1`);
    const pending = await createPendingSignup({ email: "mine@example.com", password: "password1", name: "", invite: null, next: null });
    const mine = await requestEmailChange(u, "mine@example.com");
    expect((await confirmEmailChange(mine.token)).ok).toBe(true);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM pending_signups WHERE email = 'mine@example.com'`)).toHaveLength(0);
    expect(pending).not.toBeNull();
  });

  it("goes with the account, and is not offered to a disabled one", async () => {
    const u = await createUser();
    const change = await requestEmailChange(u, "gone@example.com");
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${u}`);
    expect(await peekEmailChange(change.token)).toBeNull();
    expect(await confirmEmailChange(change.token)).toEqual({ ok: false, reason: "invalid" });
    await expect(requestEmailChange(u, "again@example.com")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const w = await createUser("w");
    await requestEmailChange(w, "w-new@example.com");
    await withAdmin((tx) => tx`DELETE FROM users WHERE id = ${w}`);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM email_changes WHERE new_email = 'w-new@example.com'`)).toHaveLength(0);
  });

  it("recognises GitHub's private placeholder address", () => {
    expect(isPlaceholderEmail("123+octo@users.noreply.github.com")).toBe(true);
    expect(isPlaceholderEmail("octo@github.com")).toBe(false);
  });
});
