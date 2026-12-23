import "server-only";
import { z } from "zod";
import { withAdmin, type Tx } from "@/lib/db";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";

export const MAINTENANCE_MESSAGE_MAX = 300;
export const maintenanceInput = z.object({
  on: z.boolean(),
  message: z.string().trim().max(MAINTENANCE_MESSAGE_MAX, `说明最多 ${MAINTENANCE_MESSAGE_MAX} 字`).default(""),
});

/**
 * Exams under way stand still during maintenance: when it ends, their start and deadline move by
 * the time it took, so nobody loses answering time. (PostgreSQL shows and lets it change everybody's
 * exams only in a transaction with the exam_clock setting: migration 0046.)
 */
async function resumeExams(tx: Tx, since: Date) {
  const pause = tx.now.getTime() - since.getTime();
  if (pause <= 0) return 0;
  const exams = await tx<{ id: string; startedAt: Date; deadlineAt: Date | null }[]>`
    SELECT id, started_at, deadline_at FROM exams
    WHERE status = 'active' AND started_at <= ${since} AND (deadline_at IS NULL OR deadline_at > ${since})`;
  const later = (d: Date) => new Date(new Date(d).getTime() + pause);
  for (const e of exams) await tx`UPDATE exams SET started_at = ${later(e.startedAt)}, deadline_at = ${e.deadlineAt && later(e.deadlineAt)} WHERE id = ${e.id}`;
  return exams.length;
}

/** Turns 维护模式 on or off, or changes its message while it is on. Returns the exams given their time back. */
export async function saveMaintenance(adminId: string, input: z.input<typeof maintenanceInput>) {
  const { on, message } = maintenanceInput.parse(input);
  return withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "settings.manage");
    const [s] = await tx<{ maintenance: boolean | number; maintenanceMessage: string; maintenanceAt: Date | null }[]>`
      SELECT maintenance, maintenance_message, maintenance_at FROM system_settings WHERE id = 1${tx.forUpdate()}`;
    const before = !!s.maintenance;
    if (on) {
      if (before && s.maintenanceMessage === message) return { exams: 0 };
      await tx`UPDATE system_settings SET maintenance = ${true}, maintenance_message = ${message}, maintenance_at = ${before ? s.maintenanceAt : tx.now} WHERE id = 1`;
      await audit(tx, actor, before ? "maintenance.message" : "maintenance.on", { label: "维护模式" }, message ? { message } : {});
      return { exams: 0 };
    }
    if (!before) return { exams: 0 };
    const since = s.maintenanceAt ? new Date(s.maintenanceAt) : tx.now;
    const exams = await resumeExams(tx, since);
    // The message stays for the next time.
    await tx`UPDATE system_settings SET maintenance = ${false}, maintenance_at = NULL WHERE id = 1`;
    await audit(tx, actor, "maintenance.off", { label: "维护模式" }, { minutes: Math.round((tx.now.getTime() - since.getTime()) / 60_000), ...(exams ? { exams } : {}) });
    return { exams };
  }, "", { settings: { exam_clock: "on" } });
}

export async function maintenanceSettings() {
  return withAdmin(async (tx) => {
    const [s] = await tx<{ maintenance: boolean | number; maintenanceMessage: string; maintenanceAt: Date | null }[]>`
      SELECT maintenance, maintenance_message, maintenance_at FROM system_settings WHERE id = 1`;
    return { on: !!s?.maintenance, message: s?.maintenanceMessage ?? "", since: s?.maintenance && s.maintenanceAt ? new Date(s.maintenanceAt) : null };
  });
}
