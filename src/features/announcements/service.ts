import "server-only";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { withAdmin, type Tx } from "@/lib/db";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";

/**
 * Site announcements (maintenance windows, news): shown at the top of 今日 to every signed-in
 * account between their start and end, until the account closes them — unless the announcement
 * cannot be closed (`dismissible` false), which then stays up for its whole window.
 */
export type AnnouncementTone = "info" | "success" | "warning";
export type Announcement = {
  id: string;
  title: string;
  body: string;
  tone: AnnouncementTone;
  /** Whether each account may close it (otherwise it shows until it ends). */
  dismissible: boolean;
  startsAt: Date;
  endsAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export const announcementInput = z
  .object({
    title: z.string().trim().min(1, "请填写标题").max(60, "标题最多 60 字"),
    body: z.string().trim().max(500, "正文最多 500 字").default(""),
    tone: z.enum(["info", "success", "warning"]).default("info"),
    dismissible: z.boolean().default(true),
    startsAt: z.coerce.date().nullish(),
    endsAt: z.coerce.date().nullish(),
  })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { path: ["endsAt"], message: "结束时间要晚于开始时间" });

const COLUMNS = (tx: Tx) => tx`a.id, a.title, a.body, a.tone, a.dismissible, a.starts_at, a.ends_at, a.created_at, a.updated_at`;
const asBool = (v: unknown) => v === true || Number(v) === 1;

/**
 * What this account should see now: current and not closed by it, those that cannot be closed
 * first, then newest first.
 */
export async function activeAnnouncements(tx: Tx): Promise<Announcement[]> {
  const rows = await tx<Announcement[]>`
    SELECT ${COLUMNS(tx)} FROM announcements a
    WHERE a.starts_at <= ${tx.now} AND (a.ends_at IS NULL OR a.ends_at > ${tx.now})
      AND (a.dismissible = ${false} OR NOT EXISTS (SELECT 1 FROM announcement_dismissals d WHERE d.announcement_id = a.id AND ${tx.owner("d")}))
    ORDER BY CASE WHEN a.dismissible = ${false} THEN 0 ELSE 1 END, a.starts_at DESC LIMIT 3`;
  return rows.map((r) => ({ ...r, dismissible: asBool(r.dismissible) }));
}

/** Closes an announcement for this account; one that cannot be closed is refused. */
export async function dismissAnnouncement(tx: Tx, id: string) {
  const [row] = await tx<{ dismissible: boolean | number }[]>`SELECT dismissible FROM announcements WHERE id = ${id}`;
  if (!row) return;
  if (!asBool(row.dismissible)) throw new ActionFailure("CONFLICT", "这条公告不能关闭。");
  await tx`INSERT INTO announcement_dismissals (owner_id, announcement_id, dismissed_at) VALUES (${tx.userId}, ${id}, ${tx.now})
    ON CONFLICT (owner_id, announcement_id) DO NOTHING`;
}

/** Undoes closing it (shortly after, from the same banner): it shows again on every device. */
export async function restoreAnnouncement(tx: Tx, id: string) {
  await tx`DELETE FROM announcement_dismissals WHERE announcement_id = ${id} AND ${tx.owner()}`;
}

export type AdminAnnouncement = Announcement & { dismissed: number; createdBy: string | null };

export async function listAnnouncements(adminId: string): Promise<AdminAnnouncement[]> {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "announcements.manage");
    const rows = await tx<AdminAnnouncement[]>`
      SELECT ${COLUMNS(tx)}, u.email AS created_by,
        (SELECT count(*) FROM announcement_dismissals d WHERE d.announcement_id = a.id) AS dismissed
      FROM announcements a LEFT JOIN users u ON u.id = a.created_by ORDER BY a.starts_at DESC LIMIT 100`;
    return rows.map((r) => ({ ...r, dismissible: asBool(r.dismissible), dismissed: Number(r.dismissed) }));
  });
}

/** Creates (no id) or edits an announcement; editing shows it again to those who closed it. */
export async function saveAnnouncement(adminId: string, id: string | null, input: unknown) {
  const data = announcementInput.parse(input);
  return withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "announcements.manage");
    const startsAt = data.startsAt ?? tx.now;
    const endsAt = data.endsAt ?? null;
    if (endsAt && endsAt <= startsAt) throw new ActionFailure("VALIDATION", "结束时间要晚于开始时间。", { fieldErrors: { endsAt: "结束时间要晚于开始时间" } });
    if (id) {
      const res = await tx`
        UPDATE announcements SET title = ${data.title}, body = ${data.body}, tone = ${data.tone}, dismissible = ${data.dismissible}, starts_at = ${startsAt}, ends_at = ${endsAt}, updated_at = ${tx.now}
        WHERE id = ${id}`;
      if (!res.count) throw new ActionFailure("NOT_FOUND", "公告不存在。");
      await tx`DELETE FROM announcement_dismissals WHERE announcement_id = ${id}`;
      await audit(tx, actor, "announcement.update", { id, label: data.title }, data.dismissible ? null : { dismissible: false });
      return id;
    }
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO announcements (title, body, tone, dismissible, starts_at, ends_at, created_by, created_at, updated_at)
      VALUES (${data.title}, ${data.body}, ${data.tone}, ${data.dismissible}, ${startsAt}, ${endsAt}, ${actor.id}, ${tx.now}, ${tx.now}) RETURNING id`;
    await audit(tx, actor, "announcement.create", { id: row.id, label: data.title }, data.dismissible ? null : { dismissible: false });
    return row.id;
  });
}

export async function deleteAnnouncement(adminId: string, id: string) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "announcements.manage");
    const [row] = await tx<{ title: string }[]>`SELECT title FROM announcements WHERE id = ${id}`;
    if (!row) throw new ActionFailure("NOT_FOUND", "公告不存在。");
    await tx`DELETE FROM announcements WHERE id = ${id}`;
    await audit(tx, actor, "announcement.delete", { id, label: row.title });
  });
}

/**
 * 下线: ends a showing (or scheduled) announcement now, keeping it and its closures; 重新上线
 * shows it again without an end (from now, if it had not started). Both are in the audit log.
 */
export async function setAnnouncementLive(adminId: string, id: string, live: boolean) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "announcements.manage");
    const [row] = await tx<{ title: string; startsAt: Date }[]>`SELECT title, starts_at FROM announcements WHERE id = ${id}`;
    if (!row) throw new ActionFailure("NOT_FOUND", "公告不存在。");
    if (live) {
      await tx`UPDATE announcements SET ends_at = NULL, updated_at = ${tx.now} WHERE id = ${id}`;
    } else {
      // A scheduled one that never started ends where it would have begun.
      const end = new Date(row.startsAt) > tx.now ? new Date(row.startsAt) : tx.now;
      await tx`UPDATE announcements SET ends_at = ${end}, updated_at = ${tx.now} WHERE id = ${id}`;
    }
    await audit(tx, actor, live ? "announcement.republish" : "announcement.unpublish", { id, label: row.title });
  });
}
