import "server-only";
import { withAdmin, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";

/**
 * The site as a whole: who administers it (super administrators here; console roles are in
 * features/admin) and whether it is a private deployment (accounts made by an administrator) or a
 * public system (anyone may sign up). Nothing here is about one learner's data or about AI.
 */
export type DeploymentMode = "private" | "public";

/** A super administrator (every console permission; official banks). */
export async function isAdministrator(tx: Tx, userId: string) {
  const rows = await tx`SELECT a.user_id FROM system_administrators a JOIN users u ON u.id=a.user_id WHERE a.user_id=${userId} AND u.disabled_at IS NULL`;
  return rows.length > 0;
}

export async function requireAdministrator(tx: Tx, userId: string) {
  if (!(await isAdministrator(tx, userId))) throw new ActionFailure("NOT_FOUND", "仅管理员可以修改系统配置或审批申请。");
}

export async function deploymentMode(): Promise<DeploymentMode> {
  return withAdmin(async (tx) => (await tx<{ deploymentMode: DeploymentMode }[]>`SELECT deployment_mode FROM system_settings WHERE id=1`)[0].deploymentMode);
}

export async function saveDeploymentMode(adminId: string, mode: DeploymentMode) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "settings.manage");
    const [{ deploymentMode: before }] = await tx<{ deploymentMode: DeploymentMode }[]>`SELECT deployment_mode FROM system_settings WHERE id=1`;
    if (before === mode) return;
    await tx`UPDATE system_settings SET deployment_mode=${mode} WHERE id=1`;
    await audit(tx, actor, "deployment.mode", { label: mode === "public" ? "公用系统" : "私人部署" }, { from: before, to: mode });
  });
}
