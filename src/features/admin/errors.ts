import "server-only";
import { withAdmin } from "@/lib/db";
import { clearErrors, listErrors, recentErrorCounts, type ErrorFilter } from "@/lib/error-log";
import { audit } from "./audit";
import { requireAdminActor } from "./actor";

/** The error log for the console (each call re-checks the administrator). */
export function adminListErrors(adminId: string, filter: ErrorFilter) {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "errors.view");
    return listErrors(tx, filter);
  });
}

export function adminRecentErrors(adminId: string) {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "errors.view");
    return recentErrorCounts(tx);
  });
}

export function clearErrorLog(adminId: string) {
  return withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "errors.clear");
    const n = await clearErrors(tx);
    await audit(tx, actor, "errors.clear", null, { entries: n });
    return n;
  });
}
