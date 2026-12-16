import "server-only";
import { z } from "zod";
import { withAdmin, type Tx } from "@/lib/db";
import { requireAdminActor, type AdminActor } from "./actor";
import { actionsOf, RETENTION_LABELS, type AuditAction, type AuditKind } from "./audit-labels";

/**
 * The audit log: one row per administrative change, written in the same transaction as the change
 * (so a change is never made without its record). Who and what are kept as labels too, so the log
 * reads the same after the accounts involved are deleted. Never holds secrets (no passwords).
 * Nobody edits or deletes entries; they expire by kind after the site's retention (below).
 */
export async function audit(
  tx: Tx,
  actor: Pick<AdminActor, "id" | "email">,
  action: AuditAction,
  target: { id?: string | null; label: string } | null = null,
  detail: Record<string, unknown> | null = null,
) {
  await tx`
    INSERT INTO admin_audit_log (actor_id, actor_label, action, target_id, target_label, detail, created_at)
    VALUES (${actor.id}, ${actor.email.slice(0, 320)}, ${action}, ${target?.id ?? null}, ${(target?.label ?? "").slice(0, 320)},
      ${detail ? tx.json(detail) : null}, ${tx.now})`;
}

export type AuditEntry = {
  id: string;
  actorId: string | null;
  actorLabel: string;
  action: AuditAction;
  targetId: string | null;
  targetLabel: string;
  detail: Record<string, unknown> | null;
  createdAt: Date;
};

export async function listAudit(
  tx: Tx,
  { action, targetId, from, until, page = 1, size = 30 }: { action?: AuditAction | null; targetId?: string | null; from?: Date | null; until?: Date | null; page?: number; size?: number },
) {
  const where = tx.join(
    [
      tx`1 = 1`,
      ...(action ? [tx`action = ${action}`] : []),
      ...(targetId ? [tx`target_id = ${targetId}`] : []),
      ...(from ? [tx`created_at >= ${from}`] : []),
      ...(until ? [tx`created_at < ${until}`] : []),
    ],
    " AND ",
  );
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM admin_audit_log WHERE ${where}`;
  const rows = await tx<AuditEntry[]>`
    SELECT id, actor_id, actor_label, action, target_id, target_label, detail, created_at FROM admin_audit_log
    WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return { rows, total: Number(n) };
}

/**
 * How long the log keeps each kind of entry, in days (null: for good). Set by administrators with
 * 站点设置 (settings.manage), never below 30 days, so a change cannot be wiped from the log at
 * once; the scheduler drops what is older (pruneAudit).
 */
export type AuditRetention = Record<AuditKind, number | null>;
const RETENTION_CHOICES = RETENTION_LABELS.map(([d]) => d) as [30, 90, 180, 365, 730, 1095];

export const auditRetentionInput = z.object({
  create: z.union([z.literal(RETENTION_CHOICES), z.null()]),
  update: z.union([z.literal(RETENTION_CHOICES), z.null()]),
  delete: z.union([z.literal(RETENTION_CHOICES), z.null()]),
});

export async function auditRetention(tx: Tx): Promise<AuditRetention> {
  const [row] = await tx<{ auditKeepCreate: number | null; auditKeepUpdate: number | null; auditKeepDelete: number | null }[]>`
    SELECT audit_keep_create, audit_keep_update, audit_keep_delete FROM system_settings WHERE id = 1`;
  const days = (v: number | null | undefined) => (v == null ? null : Number(v));
  return { create: days(row?.auditKeepCreate), update: days(row?.auditKeepUpdate), delete: days(row?.auditKeepDelete) };
}

export async function saveAuditRetention(adminId: string, input: unknown) {
  const data = auditRetentionInput.parse(input);
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "settings.manage");
    const before = await auditRetention(tx);
    if (before.create === data.create && before.update === data.update && before.delete === data.delete) return;
    await tx`UPDATE system_settings SET audit_keep_create = ${data.create}, audit_keep_update = ${data.update}, audit_keep_delete = ${data.delete} WHERE id = 1`;
    await audit(tx, actor, "audit.retention", { label: "操作日志保留时间" }, { retention: data, before });
  });
}

/** Drops entries older than their kind's retention; returns how many went, by kind. */
export async function pruneAudit(): Promise<Record<AuditKind, number>> {
  return withAdmin(async (tx) => {
    const keep = await auditRetention(tx);
    const out: Record<AuditKind, number> = { create: 0, update: 0, delete: 0 };
    for (const kind of Object.keys(out) as AuditKind[]) {
      const days = keep[kind];
      if (!days) continue;
      const res = await tx`DELETE FROM admin_audit_log WHERE action IN ${tx.in(actionsOf(kind))} AND created_at < ${new Date(tx.now.getTime() - days * 86400_000)}`;
      out[kind] = res.count;
    }
    return out;
  });
}
