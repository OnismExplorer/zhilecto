// No `server-only` marker: scripts/db-backup.ts records its runs too.
import { withAdmin, type Tx } from "@/lib/db/core";

/**
 * The last run of each background job (system_jobs), for 后台 → 系统状态: those of the scheduler
 * (/api/cron/reminders) and the database backup (scripts/db-backup.ts).
 */
export const JOBS = {
  reminders: { label: "学习提醒", description: "到点的复习提醒（推送与邮件）" },
  winback: { label: "唤回提醒", description: "几天没来的用户" },
  weekly: { label: "周报与挑战通知", description: "小组周报、每周挑战开始" },
  interviews: { label: "面试提醒", description: "求职进度里的面试，提前一天和一小时" },
  errors: { label: "错误激增检查", description: "错误集中出现时发邮件" },
  backup_check: { label: "备份检查", description: "备份超时或失败时发邮件" },
  audit: { label: "清理操作日志", description: "删除超过保留时间的日志" },
  trash: { label: "清理回收站", description: "彻底删除满 30 天的内容" },
} as const;
export type JobName = keyof typeof JOBS;
/** The database backup is its own section of the page. */
export const BACKUP_JOB = "backup";

export type JobRun = { name: string; startedAt: Date; durationMs: number; ok: boolean; okAt: Date | null; error: string | null; detail: Record<string, unknown> | null };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function recordJob(name: string, run: { startedAt: Date; durationMs: number; error?: unknown; detail?: Record<string, unknown> | null }) {
  const ok = run.error === undefined;
  const error = ok ? null : clip(run.error instanceof Error ? run.error.message : String(run.error), 1000);
  const ms = Math.max(0, Math.round(run.durationMs));
  await withAdmin(async (tx) => {
    const detail = tx.json(run.detail ?? null);
    // A failed run keeps the time and details of the last good one.
    const set = ok ? tx`, ok_at = ${run.startedAt}, detail = ${detail}` : tx``;
    const res = await tx`UPDATE system_jobs SET started_at = ${run.startedAt}, duration_ms = ${ms}, ok = ${ok}, error = ${error}${set} WHERE name = ${name}`;
    if (res.count) return;
    await tx`INSERT INTO system_jobs (name, started_at, duration_ms, ok, ok_at, error, detail)
      VALUES (${name}, ${run.startedAt}, ${ms}, ${ok}, ${ok ? run.startedAt : null}, ${error}, ${detail}) ON CONFLICT (name) DO NOTHING`;
  });
}

/** Runs one job of the scheduler: its failure is recorded and never stops the others. */
export async function runJob<T>(name: JobName, fn: () => Promise<T>): Promise<T | null> {
  const startedAt = new Date();
  let result: T | null = null;
  let failure: { error: unknown } | null = null;
  try {
    result = await fn();
  } catch (error) {
    failure = { error };
    console.error(`scheduled job "${name}" failed`, error);
  }
  try {
    await recordJob(name, { startedAt, durationMs: Date.now() - startedAt.getTime(), ...(failure ?? {}) });
  } catch (err) {
    console.error(`could not record the run of "${name}"`, err);
  }
  return result;
}

export async function listJobs(tx: Tx): Promise<JobRun[]> {
  const rows = await tx<JobRun[]>`SELECT name, started_at, duration_ms, ok, ok_at, error, detail FROM system_jobs ORDER BY name`;
  return rows.map((r) => ({ ...r, startedAt: new Date(r.startedAt), okAt: r.okAt ? new Date(r.okAt) : null, ok: !!r.ok, durationMs: Number(r.durationMs) }));
}
