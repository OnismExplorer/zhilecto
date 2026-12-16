import { describe, expect, it } from "vitest";
import { verifyPassword } from "@/lib/auth/password";
import { withAdmin, withUser } from "@/lib/db";
import { isAdministrator } from "@/features/system/service";
import { listAudit } from "@/features/admin/audit";
import { createInvite, checkInvite, listInvites, revokeInvite } from "@/features/admin/invites";
import { siteOverview } from "@/features/admin/overview";
import { createUserByAdmin, deleteUser, listUsers, resetUserPassword, setUserAdmin, setUserDisabled, signOutUser, temporaryPassword, userDetail, userFilterInput } from "@/features/admin/users";
import { activeAnnouncements, deleteAnnouncement, dismissAnnouncement, listAnnouncements, saveAnnouncement } from "@/features/announcements/service";
import { signUpWithEmail } from "@/features/auth/signup";
import { createQuestion } from "@/features/questions/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

async function makeAdmin(label = "admin") {
  const id = await createUser(label);
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return id;
}

async function addSession(userId: string, n = 1) {
  for (let i = 0; i < n; i++) {
    await withAdmin((tx) => tx`INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES (${userId}, ${`${userId}-${i}-${Math.random()}`}, ${new Date(Date.now() + 86400_000)})`);
  }
}

const sessionCount = async (userId: string) =>
  Number((await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM auth_sessions WHERE user_id = ${userId}`))[0].n);

const filter = (v: Record<string, unknown> = {}) => userFilterInput.parse(v);

describe("administration console", () => {
  it("refuses everyone who is not an administrator, inside the service itself", async () => {
    const admin = await makeAdmin();
    const user = await createUser();
    await expect(listUsers(user, filter())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setUserDisabled(user, admin, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resetUserPassword(user, admin)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createInvite(user, { maxUses: 1, days: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(saveAnnouncement(user, null, { title: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(siteOverview(user)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // A disabled administrator is no administrator.
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${admin}`);
    await expect(listUsers(admin, filter())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("disables (signing out everywhere) and enables accounts, and records both", async () => {
    const admin = await makeAdmin();
    const user = await createUser();
    await addSession(user, 2);
    await setUserDisabled(admin, user, true);
    expect(await sessionCount(user)).toBe(0);
    expect((await listUsers(admin, filter({ status: "disabled" }))).rows.map((r) => r.id)).toEqual([user]);
    await setUserDisabled(admin, user, false);
    expect((await listUsers(admin, filter({ status: "disabled" }))).total).toBe(0);
    const log = await withAdmin((tx) => listAudit(tx, { targetId: user }));
    expect(log.rows.map((r) => r.action)).toEqual(["user.enable", "user.disable"]);
    expect(log.rows[0]).toMatchObject({ actorId: admin, actorLabel: expect.stringContaining("admin-") });
  });

  it("never lets administrators act on their own account (so the last one cannot be removed)", async () => {
    const admin = await makeAdmin();
    await expect(setUserDisabled(admin, admin, true)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(setUserAdmin(admin, admin, false)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(deleteUser(admin, admin, "x")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await withAdmin((tx) => isAdministrator(tx, admin))).toBe(true);
  });

  it("grants and revokes the administrator role", async () => {
    const admin = await makeAdmin();
    const user = await createUser();
    await setUserAdmin(admin, user, true);
    expect(await withAdmin((tx) => isAdministrator(tx, user))).toBe(true);
    expect((await listUsers(admin, filter({ status: "admin" }))).total).toBe(2);
    await setUserAdmin(admin, user, false);
    expect(await withAdmin((tx) => isAdministrator(tx, user))).toBe(false);
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${user}`);
    await expect(setUserAdmin(admin, user, true)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("resets a password to a one-time one that must be replaced, and keeps it out of the log", async () => {
    const admin = await makeAdmin();
    const user = await createUser();
    await addSession(user, 3);
    const password = await resetUserPassword(admin, user);
    expect(password).toMatch(/^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);
    const [row] = await withAdmin((tx) => tx<{ passwordHash: string; mustChangePassword: boolean }[]>`SELECT password_hash, must_change_password FROM users WHERE id = ${user}`);
    expect(await verifyPassword(password, row.passwordHash)).toBe(true);
    expect(Boolean(row.mustChangePassword)).toBe(true);
    expect(await sessionCount(user)).toBe(0);
    const log = await withAdmin((tx) => listAudit(tx, { action: "user.reset_password" }));
    expect(log.total).toBe(1);
    expect(JSON.stringify(log.rows)).not.toContain(password);
    expect((await listUsers(admin, filter({ status: "reset" }))).rows.map((r) => r.id)).toEqual([user]);
  });

  it("creates accounts with a one-time password, refusing a taken email", async () => {
    const admin = await makeAdmin();
    const { userId, password } = await createUserByAdmin(admin, { email: "New@Example.com", name: "小周", admin: true });
    const [u] = await withAdmin((tx) => tx<{ email: string; passwordHash: string; mustChangePassword: boolean }[]>`SELECT email, password_hash, must_change_password FROM users WHERE id = ${userId}`);
    expect(u.email).toBe("new@example.com");
    expect(Boolean(u.mustChangePassword)).toBe(true);
    expect(await verifyPassword(password, u.passwordHash)).toBe(true);
    expect(await withAdmin((tx) => isAdministrator(tx, userId))).toBe(true);
    await expect(createUserByAdmin(admin, { email: "new@example.com" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("signs an account out of every device", async () => {
    const admin = await makeAdmin();
    const user = await createUser();
    await addSession(user, 2);
    expect(await signOutUser(admin, user)).toBe(2);
    expect(await sessionCount(user)).toBe(0);
  });

  it("deletes an account only when its email is retyped; the log keeps who it was", async () => {
    const admin = await makeAdmin();
    const user = await createUser("gone");
    await withUser(user, (tx) => createQuestion(tx, user, QUESTION));
    const [{ email }] = await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${user}`);
    await expect(deleteUser(admin, user, "wrong@example.com")).rejects.toMatchObject({ code: "VALIDATION" });
    await deleteUser(admin, user, email.toUpperCase());
    expect(await withAdmin((tx) => tx`SELECT 1 FROM users WHERE id = ${user}`)).toHaveLength(0);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM questions WHERE owner_id = ${user}`)).toHaveLength(0);
    const log = await withAdmin((tx) => listAudit(tx, { action: "user.delete" }));
    expect(log.rows[0]).toMatchObject({ targetId: user, targetLabel: email });
  });

  it("lists, searches and pages accounts, and shows one with its learning numbers", async () => {
    const admin = await makeAdmin();
    const a = await createUser("alice");
    await createUser("bob");
    await withAdmin((tx) => tx`UPDATE users SET display_name = '小林' WHERE id = ${a}`);
    expect((await listUsers(admin, filter())).total).toBe(3);
    expect((await listUsers(admin, filter({ q: "ALICE" }))).rows.map((r) => r.id)).toEqual([a]);
    expect((await listUsers(admin, filter({ q: "小林" }))).rows.map((r) => r.id)).toEqual([a]);
    expect((await listUsers(admin, filter({ q: "50%_" }))).total).toBe(0);
    const page = await listUsers(admin, filter({ size: 10, page: 1 }));
    // Accounts created within one millisecond have no fixed order: pick the row by id.
    expect(page.rows.find((r) => r.id === a)).toMatchObject({ hasPassword: true, isAdmin: false, hasGithub: false, hasWechat: false });

    await withUser(a, (tx) => createQuestion(tx, a, QUESTION));
    await addSession(a);
    const d = await userDetail(admin, a);
    expect(d).toMatchObject({ user: { id: a, displayName: "小林", inviteNote: null }, stats: { questions: 1, reviews: 0 } });
    expect(d!.sessions).toHaveLength(1);
    expect(d!.user.lastSeenAt).toBeInstanceOf(Date);
    expect(await userDetail(admin, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("counts the site for the overview", async () => {
    const admin = await makeAdmin();
    await createUser();
    const o = await siteOverview(admin);
    expect(o.users).toMatchObject({ total: 2, admins: 1, disabled: 0, new7: 2 });
    expect(o.series).toHaveLength(14);
    expect(o.series.at(-1)!.signups).toBe(2);
    expect(o.storageBytes).toBeGreaterThanOrEqual(0);
  });
});

describe("invites", () => {
  it("lets its holder sign up on a private deployment, for as many uses as it has", async () => {
    const admin = await makeAdmin();
    const { token, id } = await createInvite(admin, { note: "前端组", maxUses: 2, days: 7 });
    expect(await checkInvite(token)).toBe("active");
    await expect(signUpWithEmail({ email: "x@test.local", password: "password1", name: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const first = await signUpWithEmail({ email: "a@test.local", password: "password1", name: "A", invite: token });
    expect(first).toBeTruthy();
    // A taken email neither makes an account nor spends a use.
    expect(await signUpWithEmail({ email: "a@test.local", password: "password1", name: "", invite: token })).toBeNull();
    await signUpWithEmail({ email: "b@test.local", password: "password1", name: "", invite: token });
    expect(await checkInvite(token)).toBe("used");
    await expect(signUpWithEmail({ email: "c@test.local", password: "password1", name: "", invite: token })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const [listed] = await listInvites(admin);
    expect(listed).toMatchObject({ id, note: "前端组", uses: 2, maxUses: 2, status: "used", accounts: 2, createdBy: expect.stringContaining("admin-") });
    expect((await userDetail(admin, first!))!.user.inviteNote).toBe("前端组");
    // Only the hash is stored.
    expect(JSON.stringify(await withAdmin((tx) => tx`SELECT * FROM invites`))).not.toContain(token);
  });

  it("refuses revoked, expired and unknown links", async () => {
    const admin = await makeAdmin();
    const revoked = await createInvite(admin, { maxUses: 5, days: 7 });
    await revokeInvite(admin, revoked.id);
    expect(await checkInvite(revoked.token)).toBe("revoked");
    await expect(signUpWithEmail({ email: "r@test.local", password: "password1", name: "", invite: revoked.token })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const old = await createInvite(admin, { maxUses: 5, days: 1 });
    await withAdmin((tx) => tx`UPDATE invites SET expires_at = ${new Date(Date.now() - 1000)} WHERE id = ${old.id}`);
    expect(await checkInvite(old.token)).toBe("expired");
    expect(await checkInvite("x".repeat(32))).toBeNull();
    expect(await checkInvite("short")).toBeNull();
    await expect(signUpWithEmail({ email: "u@test.local", password: "password1", name: "", invite: "y".repeat(32) })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(revokeInvite(admin, revoked.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("announcements", () => {
  it("show within their window until each account closes them; editing shows them again", async () => {
    const admin = await makeAdmin();
    const a = await createUser();
    const b = await createUser();
    await expect(saveAnnouncement(admin, null, { title: "" })).rejects.toBeTruthy();
    await expect(saveAnnouncement(admin, null, { title: "x", startsAt: "2030-01-02", endsAt: "2030-01-01" })).rejects.toBeTruthy();

    const id = await saveAnnouncement(admin, null, { title: "周六维护", body: "22:00–23:00", tone: "warning" });
    await saveAnnouncement(admin, null, { title: "以后的", startsAt: new Date(Date.now() + 86400_000).toISOString() });
    await saveAnnouncement(admin, null, { title: "过去的", startsAt: "2020-01-01", endsAt: "2020-01-02" });
    expect((await withUser(a, (tx) => activeAnnouncements(tx))).map((x) => x.title)).toEqual(["周六维护"]);

    await withUser(a, (tx) => dismissAnnouncement(tx, id));
    await withUser(a, (tx) => dismissAnnouncement(tx, id));
    expect(await withUser(a, (tx) => activeAnnouncements(tx))).toEqual([]);
    expect(await withUser(b, (tx) => activeAnnouncements(tx))).toHaveLength(1);
    expect((await listAnnouncements(admin)).find((x) => x.id === id)).toMatchObject({ dismissed: 1, tone: "warning" });

    await saveAnnouncement(admin, id, { title: "周六维护（改期）", tone: "warning" });
    expect((await withUser(a, (tx) => activeAnnouncements(tx))).map((x) => x.title)).toEqual(["周六维护（改期）"]);
    await deleteAnnouncement(admin, id);
    expect(await withUser(b, (tx) => activeAnnouncements(tx))).toEqual([]);
    expect((await withAdmin((tx) => listAudit(tx, {}))).rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["announcement.create", "announcement.update", "announcement.delete"]),
    );
  });
});

describe("temporary passwords", () => {
  it("are 12 unambiguous characters in three groups", () => {
    const seen = new Set(Array.from({ length: 50 }, temporaryPassword));
    expect(seen.size).toBe(50);
    for (const p of seen) expect(p).not.toMatch(/[01ilIoO]/);
  });
});
