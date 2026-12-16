import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { system, withAdmin, type Tx } from "@/lib/db";
import { audit } from "./audit";
import { requireAdminActor } from "./actor";

/**
 * Invite links (/register?invite=…): sign-up for people an administrator chose, also while the
 * site is a private deployment. Only a hash of the token is stored, so a link is shown once, when
 * it is made. A link has a number of uses and an end date, and can be revoked.
 */
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const isInviteToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{32}$/.test(v);

export const inviteInput = z.object({
  note: z.string().trim().max(100, "备注最多 100 字").default(""),
  maxUses: z.coerce.number().int().min(1, "至少 1 次").max(1000, "最多 1000 次"),
  days: z.coerce.number().int().min(1).max(90),
});

export type InviteStatus = "active" | "used" | "expired" | "revoked";
export type InviteRow = {
  id: string;
  note: string;
  maxUses: number;
  uses: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  createdBy: string | null;
  status: InviteStatus;
  /** Accounts that signed up with it. */
  accounts: number;
};

export function inviteStatus(i: { uses: number; maxUses: number; expiresAt: Date; revokedAt: Date | null }, now: Date): InviteStatus {
  if (i.revokedAt) return "revoked";
  if (i.uses >= i.maxUses) return "used";
  if (i.expiresAt <= now) return "expired";
  return "active";
}

export async function createInvite(adminId: string, input: z.input<typeof inviteInput>) {
  const data = inviteInput.parse(input);
  const token = randomBytes(24).toString("base64url");
  const id = await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "invites.manage");
    const expires = new Date(tx.now.getTime() + data.days * 86400_000);
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO invites (token_hash, note, max_uses, expires_at, created_by, created_at)
      VALUES (${hash(token)}, ${data.note}, ${data.maxUses}, ${expires}, ${actor.id}, ${tx.now}) RETURNING id`;
    await audit(tx, actor, "invite.create", { id: row.id, label: data.note || "邀请链接" }, { maxUses: data.maxUses, days: data.days });
    return row.id;
  });
  return { id, token };
}

export async function listInvites(adminId: string): Promise<InviteRow[]> {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "invites.manage");
    const rows = await tx<(Omit<InviteRow, "status" | "accounts"> & { accounts: number })[]>`
      SELECT i.id, i.note, i.max_uses, i.uses, i.expires_at, i.revoked_at, i.created_at, u.email AS created_by,
        (SELECT count(*) FROM users x WHERE x.invite_id = i.id) AS accounts
      FROM invites i LEFT JOIN users u ON u.id = i.created_by
      ORDER BY i.created_at DESC LIMIT 200`;
    return rows.map((r) => ({ ...r, accounts: Number(r.accounts), status: inviteStatus(r, tx.now) }));
  });
}

export async function revokeInvite(adminId: string, id: string) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "invites.manage");
    const [row] = await tx<{ note: string }[]>`SELECT note FROM invites WHERE id = ${id} AND revoked_at IS NULL`;
    if (!row) throw new ActionFailure("NOT_FOUND", "邀请不存在或已作废。");
    await tx`UPDATE invites SET revoked_at = ${tx.now} WHERE id = ${id}`;
    await audit(tx, actor, "invite.revoke", { id, label: row.note || "邀请链接" });
  });
}

/** Whether a link can still be used (the register page). */
export async function checkInvite(token: string): Promise<InviteStatus | null> {
  if (!isInviteToken(token)) return null;
  const sql = system();
  const [row] = await sql<{ uses: number; maxUses: number; expiresAt: Date; revokedAt: Date | null }[]>`
    SELECT uses, max_uses, expires_at, revoked_at FROM invites WHERE token_hash = ${hash(token)}`;
  return row ? inviteStatus(row, sql.now) : null;
}

/** Spends one use of an invite inside the sign-up transaction; its id, or a failure saying why not. */
export async function claimInvite(tx: Tx, token: string): Promise<string> {
  const [row] = await tx<{ id: string; uses: number; maxUses: number; expiresAt: Date; revokedAt: Date | null }[]>`
    SELECT id, uses, max_uses, expires_at, revoked_at FROM invites WHERE token_hash = ${isInviteToken(token) ? hash(token) : ""}${tx.forUpdate()}`;
  const status = row ? inviteStatus(row, tx.now) : "missing";
  if (!row || status !== "active") throw new ActionFailure("FORBIDDEN", INVITE_REFUSAL[status as keyof typeof INVITE_REFUSAL]);
  await tx`UPDATE invites SET uses = uses + 1 WHERE id = ${row.id}`;
  return row.id;
}

export const INVITE_REFUSAL: Record<Exclude<InviteStatus, "active"> | "missing", string> = {
  missing: "邀请链接无效，请向管理员确认链接是否完整。",
  used: "这个邀请链接的名额已经用完了。",
  expired: "这个邀请链接已经过期了。",
  revoked: "这个邀请链接已被管理员作废。",
};
