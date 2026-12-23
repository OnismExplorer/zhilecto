import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { currentMaintenance, writesClosed } from "@/lib/maintenance";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion } from "@/features/questions/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { createExam, getExamView } from "@/features/exams/service";
import { resolveGithubIdentity } from "@/features/auth/github-service";
import { maintenanceSettings, saveMaintenance } from "@/features/system/maintenance";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const admin = async () => {
  const id = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return id;
};
const MIN = 60_000;
const since = (minutes: number) => withAdmin((tx) => tx`UPDATE system_settings SET maintenance_at = ${new Date(Date.now() - minutes * MIN)} WHERE id = 1`);
const actions = () => withAdmin(async (tx) => (await tx<{ action: string }[]>`SELECT action FROM admin_audit_log ORDER BY created_at, id`).map((r) => r.action));

describe("maintenance", () => {
  it("closes writing for everybody but the console's members, and is logged", async () => {
    const a = await admin();
    const u = await createUser();
    expect(await writesClosed(u)).toBeNull();
    await saveMaintenance(a, { on: true, message: " 预计 22:30 恢复 " });
    expect(await writesClosed(u)).toMatchObject({ message: "预计 22:30 恢复" });
    expect(await writesClosed(null)).not.toBeNull();
    expect(await writesClosed(a)).toBeNull();

    // A new message keeps the start; saving the same again changes and logs nothing.
    const { since: start } = (await currentMaintenance())!;
    await saveMaintenance(a, { on: true, message: "预计 23:00 恢复" });
    await saveMaintenance(a, { on: true, message: "预计 23:00 恢复" });
    expect(await currentMaintenance()).toEqual({ since: start, message: "预计 23:00 恢复" });

    await saveMaintenance(a, { on: false });
    await saveMaintenance(a, { on: false });
    expect(await writesClosed(u)).toBeNull();
    expect(await maintenanceSettings()).toEqual({ on: false, message: "预计 23:00 恢复", since: null });
    expect((await actions()).sort()).toEqual(["maintenance.message", "maintenance.off", "maintenance.on"]);

    await expect(saveMaintenance(u, { on: true })).rejects.toThrow();
    await expect(saveMaintenance(a, { on: true, message: "长".repeat(301) })).rejects.toThrow();
    expect(await currentMaintenance()).toBeNull();
  });

  it("stops the clock of exams under way and gives the time back", async () => {
    const a = await admin();
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse({ ...QUESTION, sourceUrl: "", sourceNote: "", externalId: "" })));
    const start = (durationMinutes: number | null) => withUser(u, async (tx) => (await createExam(tx, u, examConfigSchema.parse({ durationMinutes }))).examId);
    const [timed, open, over] = [await start(30), await start(null), await start(30)];
    const clock = (id: string, started: number, deadline: number | null) =>
      withUser(u, (tx) => tx`UPDATE exams SET started_at = ${new Date(Date.now() + started * MIN)}, deadline_at = ${deadline == null ? null : new Date(Date.now() + deadline * MIN)} WHERE id = ${id}`);
    // Maintenance began an hour ago: 20 minutes into the first (10 left); the third had run out before.
    await clock(timed, -80, -50);
    await clock(open, -80, null);
    await clock(over, -100, -70);
    await saveMaintenance(a, { on: true });
    await since(60);

    const closed = await writesClosed(u);
    const paused = (await withUser(u, (tx) => getExamView(tx, u, timed, closed!.since)))!;
    expect(paused).toMatchObject({ status: "active", paused: true });
    expect(Math.round((paused.deadlineAt!.getTime() - paused.now.getTime()) / MIN)).toBe(10);

    expect(await saveMaintenance(a, { on: false })).toEqual({ exams: 2 });
    const back = (await withUser(u, (tx) => getExamView(tx, u, timed)))!;
    expect(back).toMatchObject({ status: "active", paused: false });
    expect(Math.round((back.deadlineAt!.getTime() - back.now.getTime()) / MIN)).toBe(10);
    expect(Math.round((back.now.getTime() - back.startedAt.getTime()) / MIN)).toBe(20);
    const untimed = (await withUser(u, (tx) => getExamView(tx, u, open)))!;
    expect(Math.round((untimed.now.getTime() - untimed.startedAt.getTime()) / MIN)).toBe(20);
    expect((await withUser(u, (tx) => getExamView(tx, u, over)))!.status).toBe("submitted");
  });

  it("lets a linked GitHub account in, but makes no new account or link", async () => {
    const a = await admin();
    const u = await createUser();
    await withAdmin((tx) => tx`UPDATE system_settings SET deployment_mode = 'public' WHERE id = 1`);
    const cfg = { signup: "open", allowed: new Set() } as never;
    const profile = (id: string) => ({ id, login: `gh-${id}`, name: null, email: `gh-${id}@test.local`, avatarUrl: null }) as never;
    expect(await resolveGithubIdentity(cfg, profile("1"), "link", u)).toMatchObject({ ok: true });
    await saveMaintenance(a, { on: true });
    expect(await resolveGithubIdentity(cfg, profile("1"), "login", null)).toMatchObject({ ok: true, userId: u });
    expect(await resolveGithubIdentity(cfg, profile("2"), "login", null)).toEqual({ ok: false, error: "maintenance" });
    const other = await createUser("other");
    expect(await resolveGithubIdentity(cfg, profile("2"), "link", other)).toEqual({ ok: false, error: "maintenance" });
  });
});
