import "server-only";
import { withAdmin } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { consoleAccess } from "@/features/admin/actor";

/**
 * 维护模式: while it is on, the site can be read but not written. Checked in the places every write
 * goes through (`authed()` and the API routes that change something), not page by page. Members of
 * the site console keep writing, so that they can look after the site, try it out and open it again.
 * Signing in and out and getting back into an account stay possible for everybody.
 */
export type Maintenance = { since: Date; message: string };

export const MAINTENANCE_REFUSAL = "站点维护中，暂时只能浏览，不能保存修改。";

export async function currentMaintenance(): Promise<Maintenance | null> {
  return withAdmin(async (tx) => {
    const [s] = await tx<{ maintenance: boolean | number; maintenanceMessage: string; maintenanceAt: Date | null }[]>`
      SELECT maintenance, maintenance_message, maintenance_at FROM system_settings WHERE id = 1`;
    return s?.maintenance ? { since: s.maintenanceAt ? new Date(s.maintenanceAt) : tx.now, message: s.maintenanceMessage } : null;
  });
}

/** The maintenance that keeps this account from saving, or null when it may (none on, or a console member). */
export async function writesClosed(userId: string | null): Promise<Maintenance | null> {
  const on = await currentMaintenance();
  if (!on || !userId) return on;
  return (await withAdmin((tx) => consoleAccess(tx, userId))) ? null : on;
}

export async function assertWritable(userId: string | null) {
  if (await writesClosed(userId)) throw new ActionFailure("MAINTENANCE", MAINTENANCE_REFUSAL);
}
