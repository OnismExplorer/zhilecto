import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { siteOverview } from "@/features/admin/overview";
import { createKnowledge } from "@/features/knowledge/service";
import { createQuestion } from "@/features/questions/service";
import { backupState, checkBackup, saveBackupAlert } from "@/features/system/backup-monitor";
import { BACKUP_JOB, listJobs, recordJob, runJob } from "@/features/system/jobs";
import { systemProblems, systemStatus } from "@/features/system/status";
import { reserveAiUsage } from "@/features/ai/usage";
import type { Message } from "@/lib/mail";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const admin = async () => {
  const id = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return id;
};
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000);

describe("site overview", () => {
  it("counts everybody's content (also where row level security is forced)", async () => {
    const a = await admin();
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, QUESTION));
    await withUser(a, (tx) => createQuestion(tx, a, QUESTION));
    await withUser(u, (tx) => createKnowledge(tx, u, KNOWLEDGE));
    await withUser(u, (tx) => reserveAiUsage(tx, "grade", { limits: { hourly: 30, daily: null }, shared: true }));
    const o = await siteOverview(a);
    expect(o.content).toMatchObject({ questions: 2, knowledge: 1 });
    expect(o.aiCalls30).toBe(1);
    // Only transactions that ask for it see other accounts' rows.
    const plain = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.dialect === "postgres" ? tx.raw("1 = 1") : tx.raw("1 = 0")}`);
    expect(Number(plain[0].n)).toBe(0);
  });
});

describe("scheduled jobs", () => {
  it("records each run, and one that fails stops nothing", async () => {
    expect(await runJob("trash", async () => 3)).toBe(3);
    const [first] = await withAdmin(listJobs);
    expect(first).toMatchObject({ name: "trash", ok: true, error: null });
    expect(await runJob("trash", async () => { throw new Error("数据库忙"); })).toBeNull();
    const [second] = await withAdmin(listJobs);
    expect(second).toMatchObject({ ok: false, error: "数据库忙" });
    expect(second.okAt?.getTime()).toBe(first.startedAt.getTime());
    expect(await withAdmin(systemProblems)).toEqual(["定时任务最近一次运行失败：清理回收站"]);
  });

  it("says when the scheduler has stopped", async () => {
    await recordJob("reminders", { startedAt: ago(1), durationMs: 5 });
    expect(await withAdmin(systemProblems)).toEqual(["定时任务没有在运行，提醒、周报和自动清理都会停下"]);
  });
});

describe("backup monitor", () => {
  const mailEnv = { SMTP_URL: "smtp://127.0.0.1:1", MAIL_FROM: "知拾 <a@b.c>", APP_URL: "https://z.example" };
  async function withMail<T>(fn: () => Promise<T>) {
    Object.assign(process.env, mailEnv);
    try {
      return await fn();
    } finally {
      for (const k of Object.keys(mailEnv)) delete process.env[k];
    }
  }

  it("emails when backups stop or fail, once a day, and never without a first one", async () => {
    const a = await admin();
    const sent: Message[] = [];
    const send = async (m: Message) => void sent.push(m);
    await withMail(async () => {
      expect(await checkBackup({ send })).toBeNull();
      await recordJob(BACKUP_JOB, { startedAt: ago(10), durationMs: 1000, detail: { file: "x.db.gz", size: 2048 } });
      expect((await withAdmin((tx) => backupState(tx))).state).toBe("ok");
      expect(await checkBackup({ send })).toBeNull();
      const later = new Date(Date.now() + 40 * 3600_000);
      expect(await checkBackup({ send, now: later })).toMatchObject({ state: "overdue", sent: 1 });
      expect(sent[0].subject).toContain("48 小时");
      expect(await checkBackup({ send, now: new Date(later.getTime() + 3600_000) })).toBeNull();
      // Turned off: nothing more is sent.
      await saveBackupAlert(a, 0);
      expect(await checkBackup({ send, now: new Date(later.getTime() + 48 * 3600_000) })).toBeNull();
      await saveBackupAlert(a, 24);
      await recordJob(BACKUP_JOB, { startedAt: new Date(), durationMs: 5, error: new Error("磁盘已满") });
      const failed = await withAdmin((tx) => backupState(tx));
      expect(failed).toMatchObject({ state: "failed", last: { error: "磁盘已满", detail: { file: "x.db.gz", size: 2048 } } });
      expect(await checkBackup({ send, now: new Date(later.getTime() + 72 * 3600_000) })).toMatchObject({ state: "failed" });
      expect(sent[1].text).toContain("磁盘已满");
      // A message nobody got is tried again.
      expect(await checkBackup({ send: async () => { throw new Error("smtp"); }, now: new Date(later.getTime() + 100 * 3600_000) })).toMatchObject({ sent: 0 });
      expect(await checkBackup({ send, now: new Date(later.getTime() + 101 * 3600_000) })).toMatchObject({ sent: 1 });
    });
    await expect(saveBackupAlert(a, 5)).rejects.toThrow();
  });
});

describe("system status", () => {
  it("shows administrators the state of the site, and nobody else", async () => {
    const a = await admin();
    const s = await systemStatus(a);
    expect(s.database.pending).toEqual([]);
    expect(s.database.size).toBeGreaterThan(0);
    expect(s.app.version).toMatch(/^\d/);
    expect(s.backup.state).toBe("none");
    expect(s.jobs.every((j) => j.run === null)).toBe(true);
    expect(s.services.map((x) => x.name)).toContain("判题服务");
    await expect(systemStatus(await createUser())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await withAdmin((tx) => tx`UPDATE schema_migrations SET name = ${"renamed.sql"} WHERE name = (SELECT * FROM (SELECT max(name) FROM schema_migrations) AS m)`);
    try {
      expect((await systemStatus(a)).problems[0]).toContain("1 个数据库迁移没有执行");
    } finally {
      const { readdirSync } = await import("node:fs");
      const last = readdirSync(`db/migrations/${s.database.driver === "PostgreSQL" ? "postgres" : s.database.driver.toLowerCase()}`).sort().at(-1)!;
      await withAdmin((tx) => tx`UPDATE schema_migrations SET name = ${last} WHERE name = 'renamed.sql'`);
    }
  });
});
