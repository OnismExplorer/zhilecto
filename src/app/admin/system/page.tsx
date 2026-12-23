import { clsx } from "clsx";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes } from "@/features/attachments/media";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { StatTile } from "@/features/admin/components/stat-tile";
import { BackupAlertForm } from "@/features/system/components/backup-alert-form";
import { RefreshButton } from "@/features/system/components/refresh-button";
import { JOBS } from "@/features/system/jobs";
import { systemStatus, type ServiceState } from "@/features/system/status";
import { formatAgo } from "@/lib/ago";
import { describeDuration } from "@/lib/duration";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "系统状态" };

const TZ = "Asia/Shanghai";
const STATE: Record<ServiceState["state"], { label: string; dot: string }> = {
  on: { label: "正常", dot: "bg-good" },
  off: { label: "未启用", dot: "bg-line-strong" },
  limited: { label: "部分可用", dot: "bg-hard" },
  problem: { label: "异常", dot: "bg-again" },
};

function Card({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <h2 id={id} className="font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-ink-3">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A state in words with its colour beside it (never colour alone). */
function State({ state, label = STATE[state].label }: { state: ServiceState["state"]; label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-2">
      <span className={clsx("size-2 rounded-full", STATE[state].dot)} aria-hidden="true" />
      {label}
    </span>
  );
}

/** 系统状态: what this deployment runs on, and whether its background work and backups still happen. */
export default async function AdminSystemPage() {
  const admin = await requireAdminPage("system.view");
  const { access } = await adminAccess();
  const s = await systemStatus(admin.id);
  const { database: db, backup: b } = s;
  const full = db.disk && db.disk.free / db.disk.total < 0.1;
  const file = b.last?.detail as { file?: string; size?: number; kept?: number; remote?: { bucket: string; key: string; kept: number } } | null | undefined;
  return (
    <div className="space-y-6">
      <PageHeader title="系统状态" description="版本、数据库、定时任务、备份与外部服务的当前情况。" actions={<RefreshButton />} />

      {s.problems.length ? (
        <Alert tone="warning" title={`${s.problems.length} 项需要处理`}>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {s.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <Alert tone="success">没有发现问题。</Alert>
      )}

      <section aria-label="运行环境" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="应用版本" value={s.app.version} hint={s.app.commit ? `提交 ${s.app.commit}` : `Node.js ${s.app.node}`} />
        <StatTile label="已运行" value={<span className="text-xl">{describeDuration(s.now.getTime() - s.app.upSince.getTime())}</span>} hint={`内存 ${formatBytes(s.app.memory)}`} />
        <StatTile label="数据库" value={<span className="text-xl">{db.driver}</span>} hint={`版本 ${db.version}`} />
        <StatTile
          label="数据库大小"
          value={db.size == null ? "—" : formatBytes(db.size)}
          hint={db.disk ? <span className={full ? "font-medium text-again" : undefined}>{full ? "磁盘空间不足：" : "磁盘"}剩余 {formatBytes(db.disk.free)}</span> : `已执行 ${db.applied} 个迁移`}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card id="backup" title="数据库备份" description={<>执行 <code className="rounded bg-wash-2 px-1 py-0.5 text-xs">npm run db:backup</code> 会在这里留下记录。</>}>
          {b.last ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-ink-3">最近成功</dt>
                <dd className="mt-0.5">{b.last.okAt ? `${formatAgo(b.last.okAt, s.now)}（${formatDateTime(b.last.okAt, TZ)}）` : "没有记录"}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">最近一次运行</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                  {b.last.ok ? <Badge tone="pine">成功</Badge> : <Badge tone="warning">失败</Badge>}
                  <span className="text-ink-3">用时{b.last.durationMs < 1000 ? "不到 1 秒" : ` ${describeDuration(b.last.durationMs)}`}</span>
                </dd>
              </div>
              {file?.file && (
                <div className="col-span-2">
                  <dt className="text-xs text-ink-3">文件</dt>
                  <dd className="mt-0.5 break-all">
                    {file.file}
                    <span className="ml-2 text-ink-3">
                      {typeof file.size === "number" && formatBytes(file.size)}
                      {typeof file.kept === "number" && ` · 共保留 ${file.kept} 份`}
                    </span>
                  </dd>
                </div>
              )}
              {file?.file && (
                <div className="col-span-2">
                  <dt className="text-xs text-ink-3">云存储</dt>
                  <dd className="mt-0.5 break-all">
                    {file.remote ? (
                      <>
                        {file.remote.bucket}/{file.remote.key}
                        <span className="ml-2 text-ink-3">共保留 {file.remote.kept} 份</span>
                      </>
                    ) : (
                      <span className="text-ink-3">没有上传，备份只在服务器本机。设置 BACKUP_S3_* 后会自动上传。</span>
                    )}
                  </dd>
                </div>
              )}
              {!b.last.ok && b.last.error && (
                <div className="col-span-2">
                  <dt className="text-xs text-ink-3">失败原因</dt>
                  <dd className="mt-0.5 break-words text-again">{b.last.error}</dd>
                </div>
              )}
            </dl>
          ) : (
            <Alert tone="info">还没有备份记录。如果用其他方式备份，可以忽略；否则请按部署文档设置每天自动备份。</Alert>
          )}
          <div className="mt-5 border-t border-line pt-4">
            <BackupAlertForm hours={b.alertHours} canEdit={access.permissions.includes("settings.manage")} mail={s.services[0].state === "on"} />
          </div>
        </Card>

        <Card id="services" title="服务" description="没有启用的服务不影响其他功能。">
          <ul className="divide-y divide-line">
            {s.services.map((x) => (
              <li key={x.name} className="flex items-start justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="font-medium">{x.name}</div>
                  <div className="mt-0.5 break-words text-xs text-ink-3">{x.detail}</div>
                </div>
                <State state={x.state} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card
        id="jobs"
        title="定时任务"
        description={
          s.scheduler.state === "never"
            ? "还没有运行过。服务启动后一分钟内会执行第一轮。"
            : `每 5 分钟执行一轮，最近一轮在${formatAgo(s.scheduler.last, s.now)}。${s.scheduler.external ? "由外部调度器触发。" : ""}`
        }
      >
        <ul className="divide-y divide-line">
          {s.jobs.map(({ name, run }) => (
            <li key={name} className="flex items-start justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
              <div className="min-w-0">
                <div className="font-medium">{JOBS[name].label}</div>
                <div className="mt-0.5 text-xs text-ink-3">{JOBS[name].description}</div>
                {run && !run.ok && <div className="mt-1 break-words text-xs text-again">{run.error}</div>}
              </div>
              <div className="shrink-0 text-right">
                <State state={!run ? "off" : run.ok ? "on" : "problem"} label={!run ? "尚未运行" : run.ok ? "成功" : "失败"} />
                {run && <div className="tabular mt-0.5 text-2xs text-ink-3">{formatAgo(run.startedAt, s.now)}</div>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
