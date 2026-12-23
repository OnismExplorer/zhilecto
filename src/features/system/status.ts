import "server-only";
import { readdir, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { withAdmin, type Tx } from "@/lib/db";
import { mailConfigured } from "@/lib/mail";
import { pushSubject, vapidPublicKey } from "@/lib/push";
import { getJudge } from "@/lib/judge";
import { githubEnabled } from "@/lib/auth/github";
import { wechatEnabled } from "@/features/auth/wechat";
import { requireAdminActor } from "@/features/admin/actor";
import { environmentConfig } from "@/features/ai/model-settings";
import { backupState, type BackupState } from "./backup-monitor";
import { listJobs, JOBS, type JobName, type JobRun } from "./jobs";
import pkg from "../../../package.json";

/** The scheduler looks in every five minutes; three missed rounds mean it is not running. */
export const SCHEDULER_LATE_MS = 16 * 60_000;

export type ServiceState = { name: string; /** limited: works, but not everywhere. */ state: "on" | "off" | "limited" | "problem"; detail: string };
export type SystemStatus = {
  app: { version: string; commit: string | null; node: string; upSince: Date; memory: number };
  database: { driver: string; version: string; size: number | null; disk: { free: number; total: number } | null; pending: string[] | null; applied: number };
  scheduler: { state: "ok" | "late" | "never"; last: Date | null; external: boolean };
  jobs: { name: JobName; run: JobRun | null }[];
  backup: BackupState;
  services: ServiceState[];
  problems: string[];
  now: Date;
};

const DRIVER = { sqlite: "SQLite", postgres: "PostgreSQL", mysql: "MySQL" } as const;

/** Migrations in this version of the app that the database has not had (null: cannot tell). */
async function migrations(tx: Tx) {
  const applied = new Set((await tx<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
  try {
    const files = (await readdir(path.join(/* turbopackIgnore: true */ process.cwd(), "db", "migrations", tx.dialect))).filter((f) => f.endsWith(".sql")).sort();
    return { applied: applied.size, pending: files.filter((f) => !applied.has(f)) };
  } catch {
    return { applied: applied.size, pending: null };
  }
}

const sqliteFile = () => path.resolve(/* turbopackIgnore: true */ process.env.SQLITE_PATH || path.join("data", "zhilecto.db"));

async function databaseInfo(tx: Tx) {
  if (tx.dialect === "sqlite") {
    const [{ v }] = await tx<{ v: string }[]>`SELECT sqlite_version() AS v`;
    let size: number | null = null;
    let disk: { free: number; total: number } | null = null;
    try {
      const file = sqliteFile();
      size = 0;
      for (const f of [file, `${file}-wal`]) size += (await stat(/* turbopackIgnore: true */ f).catch(() => null))?.size ?? 0;
      const fs = await statfs(path.dirname(file));
      disk = { free: fs.bavail * fs.bsize, total: fs.blocks * fs.bsize };
    } catch {
      /* the sizes are a courtesy */
    }
    return { version: v, size, disk };
  }
  if (tx.dialect === "postgres") {
    const [r] = await tx<{ v: string; size: number }[]>`SELECT current_setting('server_version') AS v, pg_database_size(current_database()) AS size`;
    return { version: r.v.split(" ")[0], size: Number(r.size), disk: null };
  }
  const [r] = await tx<{ v: string; size: number }[]>`
    SELECT version() AS v, (SELECT sum(data_length + index_length) FROM information_schema.tables WHERE table_schema = database()) AS size`;
  return { version: r.v.split("-")[0], size: Number(r.size ?? 0), disk: null };
}

/** GET /healthz of a judge service (it answers without a token). */
async function judgeAnswers(url: string) {
  try {
    const res = await fetch(new URL("healthz", url), { signal: AbortSignal.timeout(2500), redirect: "error", cache: "no-store" });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

async function judgeState(): Promise<ServiceState> {
  const name = "判题服务";
  try {
    if (!getJudge().available) return { name, state: "off", detail: "未配置：浏览器能运行的语言在浏览器里判题，其他语言自评" };
  } catch {
    return { name, state: "problem", detail: "判题服务的环境变量有误，请对照部署文档检查" };
  }
  const urls = [
    ...(process.env.JUDGE_PROVIDER === "http" && process.env.JUDGE_URL ? [["远程", process.env.JUDGE_URL]] : []),
    ...(process.env.JUDGE_LOCAL_URL ? [["本机", process.env.JUDGE_LOCAL_URL]] : []),
  ];
  const answers = await Promise.all(urls.map(async ([label, url]) => ({ label, ok: await judgeAnswers(url) })));
  const down = answers.filter((a) => !a.ok).map((a) => a.label);
  return down.length
    ? { name, state: "problem", detail: `${down.join("、")}判题服务没有响应` }
    : { name, state: "on", detail: `${answers.map((a) => a.label).join("、")}判题服务正常` };
}

async function services(tx: Tx): Promise<ServiceState[]> {
  const [model] = await tx<{ model: string; enabled: boolean }[]>`SELECT model, enabled FROM ai_model_settings WHERE scope = 'system'`;
  const env = model ? null : environmentConfig();
  const push = vapidPublicKey() ? pushSubject() : null;
  return [
    { name: "发信邮箱", state: mailConfigured() ? "on" : "off", detail: mailConfigured() ? "已配置：注册确认、找回密码、提醒邮件可用" : "未配置 SMTP_URL、MAIL_FROM、APP_URL：无法找回密码，也不会发提醒邮件" },
    !push
      ? { name: "浏览器推送", state: "off", detail: "没有可用的推送密钥" }
      : push.subject === null
        ? { name: "浏览器推送", state: "limited", detail: push.problem }
        : { name: "浏览器推送", state: "on", detail: "已配置：复习提醒可以推送到设备" },
    {
      name: "共享 AI 模型",
      state: model ? (model.enabled ? "on" : "off") : env ? "on" : "off",
      detail: model ? (model.enabled ? model.model : `${model.model}（已停用）`) : env ? `${env.model}（来自环境变量）` : "未配置：用户只能使用自己的模型密钥",
    },
    { name: "GitHub 登录", state: githubEnabled() ? "on" : "off", detail: githubEnabled() ? "已配置" : "未配置" },
    { name: "微信小程序登录", state: wechatEnabled() ? "on" : "off", detail: wechatEnabled() ? "已配置" : "未配置" },
  ];
}

function schedulerState(jobs: JobRun[], now: Date): SystemStatus["scheduler"] {
  const own = jobs.filter((j) => j.name in JOBS);
  const last = own.reduce<Date | null>((l, j) => (!l || j.startedAt > l ? j.startedAt : l), null);
  return { state: !last ? "never" : now.getTime() - last.getTime() > SCHEDULER_LATE_MS ? "late" : "ok", last, external: process.env.REMINDERS_DISABLED === "1" };
}

/** What needs an administrator's attention, in a sentence each (also counted on the overview). */
function problemsOf(s: { pending: string[] | null; scheduler: SystemStatus["scheduler"]; jobs: JobRun[]; backup: BackupState; now: Date }) {
  const out: string[] = [];
  if (s.pending?.length) out.push(`有 ${s.pending.length} 个数据库迁移没有执行，请运行 npm run db:migrate`);
  // Just started: the first round comes within a minute.
  if (s.scheduler.state === "late" || (s.scheduler.state === "never" && process.uptime() > SCHEDULER_LATE_MS / 1000)) out.push("定时任务没有在运行，提醒、周报和自动清理都会停下");
  const failed = s.jobs.filter((j) => j.name in JOBS && !j.ok).map((j) => JOBS[j.name as JobName].label);
  if (failed.length) out.push(`定时任务最近一次运行失败：${failed.join("、")}`);
  if (s.backup.state === "failed") out.push("最近一次数据库备份失败");
  if (s.backup.state === "overdue") out.push(`超过 ${s.backup.alertHours} 小时没有新的数据库备份`);
  return out;
}

export async function systemProblems(tx: Tx) {
  const [jobs, backup, { pending }] = [await listJobs(tx), await backupState(tx), await migrations(tx)];
  return problemsOf({ pending, scheduler: schedulerState(jobs, tx.now), jobs, backup, now: tx.now });
}

export async function systemStatus(adminId: string): Promise<SystemStatus> {
  // The judge is asked outside the transaction: it may take seconds to not answer.
  const judge = judgeState();
  const base = await withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "system.view");
    const jobs = await listJobs(tx);
    const backup = await backupState(tx);
    const m = await migrations(tx);
    const info = await databaseInfo(tx);
    const scheduler = schedulerState(jobs, tx.now);
    return {
      database: { driver: DRIVER[tx.dialect], ...info, ...m },
      scheduler,
      jobs: (Object.keys(JOBS) as JobName[]).map((name) => ({ name, run: jobs.find((j) => j.name === name) ?? null })),
      backup,
      services: await services(tx),
      problems: problemsOf({ pending: m.pending, scheduler, jobs, backup, now: tx.now }),
      now: tx.now,
    };
  });
  const all = [...base.services, await judge];
  return {
    ...base,
    services: all,
    problems: [...base.problems, ...all.filter((s) => s.state === "problem").map((s) => `${s.name}：${s.detail}`)],
    app: { version: pkg.version, commit: process.env.ZL_BUILD_COMMIT || null, node: process.versions.node, upSince: new Date(Date.now() - process.uptime() * 1000), memory: process.memoryUsage().rss },
  };
}
