import { describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import { totp } from "@/lib/auth/totp";
import { listAudit } from "@/features/admin/audit";
import { resetUserTotp, userDetail } from "@/features/admin/users";
import {
  CHALLENGE_ATTEMPTS,
  confirmTotpSetup,
  consumeLoginChallenge,
  createLoginChallenge,
  disableTotp,
  failLoginChallenge,
  findLoginChallenge,
  regenerateRecoveryCodes,
  startTotpSetup,
  totpEnabled,
  twoFactorStatus,
  verifySecondFactor,
} from "@/features/auth/two-factor";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const STEP = 30_000;

/** An account with two-step verification on; returns its secret and recovery codes. */
async function enabled(label = "user") {
  const id = await createUser(label);
  const { secret } = await startTotpSetup(id, `${label}@test.local`);
  const codes = await confirmTotpSetup(id, totp(secret));
  return { id, secret, codes };
}

describe("two-step verification", () => {
  it("is set up from a code of the new secret, which is stored encrypted", async () => {
    const id = await createUser();
    const { secret, uri } = await startTotpSetup(id, "me@test.local");
    expect(uri).toContain(`secret=${secret}`);
    expect(await totpEnabled(id)).toBe(false);
    // Starting again replaces the secret that was never confirmed.
    const again = await startTotpSetup(id, "me@test.local");
    await expect(confirmTotpSetup(id, totp(secret))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(confirmTotpSetup(id, "000000")).rejects.toMatchObject({ code: "VALIDATION" });
    const codes = await confirmTotpSetup(id, totp(again.secret));
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const [row] = await withAdmin((tx) => tx<{ secret: string }[]>`SELECT secret FROM user_totp WHERE user_id = ${id}`);
    expect(row.secret).not.toContain(again.secret);
    expect(await twoFactorStatus(id)).toMatchObject({ enabled: true, recoveryLeft: 10 });
    await expect(startTotpSetup(id, "me@test.local")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("accepts each code once, and only a code of this account", async () => {
    const { id, secret } = await enabled();
    const other = await enabled("other");
    // The setup spent the current step: the next one (within the window) is still good, once.
    const next = totp(secret, Date.now() + STEP);
    expect(await verifySecondFactor(other.id, next)).toBeNull();
    expect(await verifySecondFactor(id, next)).toBe("totp");
    expect(await verifySecondFactor(id, next)).toBeNull();
    // An earlier step than one already accepted is refused too.
    expect(await verifySecondFactor(id, totp(secret))).toBeNull();
    expect(await verifySecondFactor(id, "12345")).toBeNull();
    expect(await verifySecondFactor(id, "")).toBeNull();
  });

  it("takes each recovery code once, in any case or spacing", async () => {
    const { id, codes } = await enabled();
    expect(await verifySecondFactor(id, codes[0].toUpperCase().replace("-", " "))).toBe("recovery");
    expect(await verifySecondFactor(id, codes[0])).toBeNull();
    expect(await verifySecondFactor(id, "aaaaa-aaaaa")).toBeNull();
    expect((await twoFactorStatus(id)).recoveryLeft).toBe(9);
    // New codes replace all the old ones.
    const fresh = await regenerateRecoveryCodes(id);
    expect(await verifySecondFactor(id, codes[1])).toBeNull();
    expect(await verifySecondFactor(id, fresh[0])).toBe("recovery");
    expect((await twoFactorStatus(id)).recoveryLeft).toBe(9);
  });

  it("is off again with nothing left behind", async () => {
    const { id, codes } = await enabled();
    const token = await createLoginChallenge(id, "password", null);
    await disableTotp(id);
    expect(await twoFactorStatus(id)).toEqual({ enabled: false, since: null, recoveryLeft: 0 });
    expect(await verifySecondFactor(id, codes[0])).toBeNull();
    expect(await findLoginChallenge(token)).toBeNull();
    await expect(regenerateRecoveryCodes(id)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("sign-ins waiting for their code", () => {
  it("are found by their token until spent, and spent once", async () => {
    const { id } = await enabled();
    const token = await createLoginChallenge(id, "github", "/banks");
    expect(await findLoginChallenge(token)).toMatchObject({ userId: id, method: "github", next: "/banks", mustChangePassword: false });
    expect(await findLoginChallenge("x".repeat(43))).toBeNull();
    expect(await findLoginChallenge(undefined)).toBeNull();
    expect(await consumeLoginChallenge(token)).toBe(true);
    expect(await consumeLoginChallenge(token)).toBe(false);
    expect(await findLoginChallenge(token)).toBeNull();
  });

  it("end after five wrong codes, when they expire, or when the account is disabled", async () => {
    const { id } = await enabled();
    const token = await createLoginChallenge(id, "password", null);
    for (let left = CHALLENGE_ATTEMPTS - 1; left >= 1; left--) expect(await failLoginChallenge(token)).toBe(left);
    expect(await findLoginChallenge(token)).not.toBeNull();
    expect(await failLoginChallenge(token)).toBe(0);
    expect(await findLoginChallenge(token)).toBeNull();

    const old = await createLoginChallenge(id, "password", null);
    await withAdmin((tx) => tx`UPDATE login_challenges SET expires_at = ${new Date(Date.now() - 1000)} WHERE user_id = ${id}`);
    expect(await findLoginChallenge(old)).toBeNull();

    const live = await createLoginChallenge(id, "password", null);
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${id}`);
    expect(await findLoginChallenge(live)).toBeNull();
  });
});

describe("administrators", () => {
  it("can turn it off for an account that lost its authenticator, which is told", async () => {
    const root = await createUser("root");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${root})`);
    const { id } = await enabled();
    const plain = await createUser();
    expect((await userDetail(root, id))?.user.hasTotp).toBe(true);
    await expect(resetUserTotp(plain, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resetUserTotp(root, plain)).rejects.toMatchObject({ code: "CONFLICT" });
    await resetUserTotp(root, id);
    expect(await totpEnabled(id)).toBe(false);
    const [note] = await withAdmin((tx) => tx<{ title: string }[]>`SELECT title FROM notifications WHERE owner_id = ${id}`);
    expect(note.title).toBe("两步验证已被管理员关闭");
    expect((await withAdmin((tx) => listAudit(tx, { targetId: id }))).rows[0]).toMatchObject({ action: "user.reset_2fa" });
  });
});
