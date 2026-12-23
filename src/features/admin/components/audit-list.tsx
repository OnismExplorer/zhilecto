import Link from "next/link";
import { formatDateTime } from "@/lib/time";
import { AUDIT_ACTIONS, AUDIT_KINDS, type AuditKind } from "../audit-labels";
import { isPermission, PERMISSIONS } from "../permissions";
import type { AuditEntry } from "../audit";

const SITE_TZ = "Asia/Shanghai";

/** Lines of the audit log: when, who, what, on what. */
export function AuditList({ rows, compact = false }: { rows: AuditEntry[]; compact?: boolean }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-ink-3">还没有操作记录。</p>;
  return (
    <ol className="divide-y divide-line">
      {rows.map((r) => {
        const userTarget = r.targetId && r.action.startsWith("user.") && r.action !== "user.delete";
        return (
          <li key={r.id} className={`flex flex-wrap items-baseline gap-x-3 py-3 text-sm ${compact ? "gap-y-0.5" : "gap-y-1"}`}>
            <time className={`tabular shrink-0 text-xs text-ink-3 ${compact ? "w-full" : "w-32"}`} dateTime={new Date(r.createdAt).toISOString()}>
              {formatDateTime(r.createdAt, SITE_TZ)}
            </time>
            <span className="min-w-0 flex-1">
              <span className="text-ink-2">{r.actorLabel || "已删除的管理员"}</span>
              <span className="mx-1.5 font-medium text-ink">{AUDIT_ACTIONS[r.action] ?? r.action}</span>
              {r.targetLabel &&
                (userTarget ? (
                  <Link href={`/admin/users/${r.targetId}`} className="break-all text-pine hover:underline">
                    {r.targetLabel}
                  </Link>
                ) : (
                  <span className="break-all text-ink-2">{r.targetLabel}</span>
                ))}
              {!compact && r.detail && <AuditDetail detail={r.detail} />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function AuditDetail({ detail }: { detail: Record<string, unknown> }) {
  const parts: string[] = [];
  if (typeof detail.sessions === "number") parts.push(`${detail.sessions} 台设备`);
  if (typeof detail.points === "number") parts.push(`${detail.points} 积分`);
  if (typeof detail.maxUses === "number") parts.push(`${detail.maxUses} 次`);
  if (typeof detail.days === "number") parts.push(`${detail.days} 天有效`);
  if (typeof detail.entries === "number") parts.push(`${detail.entries} 条`);
  if (typeof detail.minutes === "number") parts.push(`历时 ${detail.minutes} 分钟`);
  if (typeof detail.exams === "number") parts.push(`${detail.exams} 场考试补回时间`);
  if (typeof detail.message === "string") parts.push(`「${detail.message}」`);
  if (detail.status === "approved") parts.push("通过");
  if (detail.status === "rejected") parts.push("拒绝");
  if (detail.admin === true) parts.push("超级管理员");
  if (detail.dismissible === false) parts.push("不可关闭");
  if (detail.to === "public" || detail.to === "private") parts.push(detail.to === "public" ? "→ 公用系统" : "→ 私人部署");
  if (typeof detail.members === "number") parts.push(`${detail.members} 人失去该角色`);
  if (typeof detail.renamed === "string") parts.push(`原名「${detail.renamed}」`);
  const names = (v: unknown) => (Array.isArray(v) ? v.map((x) => (isPermission(x) ? PERMISSIONS[x].label : String(x))) : []);
  if (names(detail.permissions).length) parts.push(`权限：${names(detail.permissions).join("、")}`);
  if (names(detail.added).length) parts.push(`+ ${names(detail.added).join("、")}`);
  if (names(detail.removed).length) parts.push(`− ${names(detail.removed).join("、")}`);
  if (detail.retention && typeof detail.retention === "object") {
    const r = detail.retention as Partial<Record<AuditKind, number | null>>;
    parts.push((Object.keys(AUDIT_KINDS) as AuditKind[]).map((k) => `${AUDIT_KINDS[k].label} ${r[k] ? `${r[k]} 天` : "永久"}`).join(" · "));
  }
  if (detail.limits && typeof detail.limits === "object") {
    const l = detail.limits as { hourly?: number | null; daily?: number | null };
    parts.push(l.hourly == null && l.daily == null ? "跟随全站" : [l.hourly != null && `每小时 ${l.hourly} 次`, l.daily != null && `共享每天 ${l.daily} 次`].filter(Boolean).join(" · "));
  }
  if (typeof detail.to === "number") parts.push(detail.to ? `超过 ${detail.to} 小时` : "不提醒");
  return parts.length ? <span className="ml-2 text-xs text-ink-3">（{parts.join("，")}）</span> : null;
}
