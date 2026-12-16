import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { recentLogins, recordLogin } from "@/lib/auth/login-events";
import { system, withAdmin, withUser } from "@/lib/db";
import { listSessions, revokeOtherSessions, revokeSessionById } from "@/features/account/sessions";
import { readAvatar, removeAvatar, saveAvatar } from "@/features/account/avatar";
import { listNotifications, markRead, deleteRead, notify, unreadCount } from "@/features/notifications/service";
import { syncAchievements } from "@/features/achievements/service";
import { pointBalance } from "@/features/points/service";
import { requestSharedModel, reviewSharedModel } from "@/features/ai/model-settings";
import { listAudit } from "@/features/admin/audit";
import { createQuestion } from "@/features/questions/service";
import { bumpActivity } from "@/features/engagement/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const isPostgres = async () => (await withAdmin(async (tx) => tx.dialect)) === "postgres";

describe("sign-in history", () => {
  it("records sign-ins and wrong passwords per account, newest first, for half a year", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await recordLogin(u, "password", false);
    // Both could land in the same millisecond; the failed one is a second older.
    await withAdmin((tx) => tx`UPDATE login_events SET created_at = ${new Date(Date.now() - 1000)} WHERE user_id = ${u}`);
    await recordLogin(u, "password", true);
    await recordLogin(other, "github", true);
    const list = await recentLogins(u);
    expect(list.map((e) => [e.method, e.success])).toEqual([["password", true], ["password", false]]);

    await withAdmin((tx) => tx`UPDATE login_events SET created_at = ${new Date(Date.now() - 200 * 86400_000)} WHERE user_id = ${u}`);
    await recordLogin(u, "wechat", true);
    expect((await recentLogins(u)).map((e) => e.method)).toEqual(["wechat"]);
    expect(await recentLogins(other)).toHaveLength(1);
  });
});

describe("devices", () => {
  it("lists an account's sessions, marks this one, and signs out only its own others", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const add = (userId: string, hash: string, ua: string | null) =>
      withAdmin((tx) => tx`INSERT INTO auth_sessions (user_id, token_hash, expires_at, user_agent) VALUES (${userId}, ${hash}, ${new Date(Date.now() + 86400_000)}, ${ua})`);
    await add(u, "mine-1", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1");
    await add(u, "mine-2", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36");
    await add(u, "mine-3", null);
    await add(other, "theirs", null);
    const devices = await listSessions(u, "mine-1");
    expect(devices).toHaveLength(3);
    expect(devices.filter((d) => d.current).map((d) => d.userAgent)).toEqual([expect.stringContaining("iPhone")]);

    // Someone else's session id does nothing.
    const [theirs] = await listSessions(other);
    expect(await revokeSessionById(u, theirs.id)).toBe(0);
    const windows = devices.find((d) => d.userAgent?.includes("Windows"))!;
    expect(await revokeSessionById(u, windows.id)).toBe(1);
    expect(await revokeOtherSessions(u, "mine-1")).toBe(1);
    expect((await listSessions(u, "mine-1")).map((d) => d.current)).toEqual([true]);
    expect(await listSessions(other)).toHaveLength(1);
  });
});

describe("notifications", () => {
  it("are written by whoever causes them and read, marked and cleared only by their owner", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await withAdmin((tx) => notify(tx, u, { kind: "account", title: "一", href: "/x" }));
    await withUser(u, (tx) => notify(tx, u, { kind: "achievement", title: "二" }));
    expect(await withUser(u, (tx) => unreadCount(tx))).toBe(2);
    expect(await withUser(other, (tx) => unreadCount(tx))).toBe(0);
    expect((await withUser(other, (tx) => listNotifications(tx))).total).toBe(0);
    if (await isPostgres()) expect(await withUser(other, (tx) => tx`SELECT id FROM notifications`)).toHaveLength(0);
    // Another account cannot write into this one.
    await expect(withUser(other, (tx) => notify(tx, u, { kind: "account", title: "x" }))).rejects.toBeTruthy();

    const { rows } = await withUser(u, (tx) => listNotifications(tx));
    expect(rows.map((r) => r.title)).toEqual(["二", "一"]);
    expect(await withUser(other, (tx) => markRead(tx, [rows[0].id]))).toBe(0);
    expect(await withUser(u, (tx) => markRead(tx, [rows[0].id]))).toBe(1);
    expect(await withUser(u, (tx) => unreadCount(tx))).toBe(1);
    expect((await withUser(u, (tx) => listNotifications(tx, { unread: true }))).rows.map((r) => r.title)).toEqual(["一"]);
    expect(await withUser(u, (tx) => markRead(tx))).toBe(1);
    expect(await withUser(u, (tx) => deleteRead(tx))).toBe(2);
    expect((await withUser(u, (tx) => listNotifications(tx))).total).toBe(0);
  });

  it("tell an applicant how their AI access request was decided (and the decision is logged)", async () => {
    const admin = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
    const u = await createUser();
    await requestSharedModel(u, "用来练习面试题的评分");
    await expect(reviewSharedModel(u, u, "approved", "")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await reviewSharedModel(admin, u, "approved", "");
    const { rows } = await withUser(u, (tx) => listNotifications(tx));
    expect(rows).toEqual([expect.objectContaining({ kind: "ai_access", title: "共享 AI 模型申请已通过", href: "/manage/ai/models" })]);
    expect((await withAdmin((tx) => listAudit(tx, { action: "ai.review" }))).rows[0]).toMatchObject({ targetId: u, detail: { status: "approved" } });
  });
});

describe("achievements", () => {
  it("unlock once when reached, with points and a notification", async () => {
    const u = await createUser();
    const first = await withUser(u, (tx) => syncAchievements(tx, u));
    expect(first.unlocked).toEqual([]);
    expect(first.states.find((s) => s.code === "first_review")).toMatchObject({ unlockedAt: null, value: 0 });

    const q = await withUser(u, (tx) => createQuestion(tx, u, QUESTION));
    await withUser(u, async (tx) => {
      await tx`INSERT INTO review_logs (owner_id, question_id, rating, reviewed_at, next_due_at, interval_seconds, familiar_streak, was_new, algorithm_version, request_id)
        VALUES (${u}, ${q.id}, 'good', ${tx.now}, ${new Date(tx.now.getTime() + 86400_000)}, 86400, 1, true, 'v1', ${randomUUID()})`;
      await bumpActivity(tx, u, 1);
    });
    const second = await withUser(u, (tx) => syncAchievements(tx, u));
    expect(second.unlocked).toEqual(["first_review"]);
    expect(second.states.find((s) => s.code === "first_review")!.unlockedAt).toBeInstanceOf(Date);
    expect(await withUser(u, (tx) => pointBalance(tx, u))).toBe(10);
    expect((await withUser(u, (tx) => listNotifications(tx))).rows.map((r) => r.title)).toEqual(["解锁成就「初次复习」"]);

    // Again: nothing new.
    expect((await withUser(u, (tx) => syncAchievements(tx, u))).unlocked).toEqual([]);
    expect(await withUser(u, (tx) => pointBalance(tx, u))).toBe(10);
  });
});

describe("avatars", () => {
  const png = () => {
    const b = new Uint8Array(64);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return b;
  };

  it("accept small PNG, JPEG or WebP pictures by their bytes, and can be removed", async () => {
    const u = await createUser();
    await expect(saveAvatar(u, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveAvatar(u, new Uint8Array(0))).rejects.toMatchObject({ code: "VALIDATION" });
    const big = new Uint8Array(600 * 1024);
    big.set(png());
    await expect(saveAvatar(u, big)).rejects.toMatchObject({ code: "LIMIT" });

    const url = await saveAvatar(u, png());
    expect(url).toMatch(new RegExp(`^/api/avatars/${u}\\?v=[0-9a-z]+$`));
    expect((await system()<{ avatarUrl: string }[]>`SELECT avatar_url FROM users WHERE id = ${u}`)[0].avatarUrl).toBe(url);
    expect(await readAvatar(u)).toMatchObject({ mime: "image/png" });
    const again = await saveAvatar(u, png());
    expect(again).not.toBe(url);

    await removeAvatar(u);
    expect(await readAvatar(u)).toBeNull();
    expect((await system()<{ avatarUrl: string | null }[]>`SELECT avatar_url FROM users WHERE id = ${u}`)[0].avatarUrl).toBeNull();
  });
});
