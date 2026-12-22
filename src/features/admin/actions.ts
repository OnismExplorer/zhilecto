"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { publishChange } from "@/lib/realtime";
import { adminAction } from "./guard";
import { createUserByAdmin, deleteUser, resetUserPassword, resetUserTotp, setUserAdmin, setUserDisabled, signOutUser } from "./users";
import { createInvite, revokeInvite } from "./invites";
import { deleteAnnouncement, saveAnnouncement, setAnnouncementLive } from "@/features/announcements/service";
import { clearErrorLog } from "./errors";
import { deleteRole, saveRole, setUserRoles } from "./roles";
import { saveAuditRetention } from "./audit";

/**
 * Server actions of the administration console; each checks console membership (adminAction) and
 * the service behind it checks the permission it needs, inside its own transaction.
 */

const id = z.uuid();

function refreshUser(userId: string) {
  revalidatePath("/admin", "layout");
  revalidatePath(`/admin/users/${userId}`);
}

/** Returns the new account's one-time password, to be handed over once. */
export async function createUserAction(input: unknown) {
  return adminAction(async (admin) => {
    const res = await createUserByAdmin(admin.id, input as never);
    revalidatePath("/admin", "layout");
    return res;
  });
}

export async function setUserDisabledAction(userId: string, disabled: boolean) {
  return adminAction(async (admin) => {
    await setUserDisabled(admin.id, id.parse(userId), z.boolean().parse(disabled));
    refreshUser(userId);
    // Open pages of that account find their session gone and go to the sign-in page.
    await publishChange(userId);
  });
}

export async function setUserAdminAction(userId: string, admin: boolean) {
  return adminAction(async (actor) => {
    await setUserAdmin(actor.id, id.parse(userId), z.boolean().parse(admin));
    refreshUser(userId);
    await publishChange(userId);
  });
}

export async function signOutUserAction(userId: string) {
  return adminAction(async (admin) => {
    const n = await signOutUser(admin.id, id.parse(userId));
    refreshUser(userId);
    await publishChange(userId);
    return { sessions: n };
  });
}

/** Returns the one-time password, to be shown once to the administrator. */
export async function resetUserPasswordAction(userId: string) {
  return adminAction(async (admin) => {
    const password = await resetUserPassword(admin.id, id.parse(userId));
    refreshUser(userId);
    await publishChange(userId);
    return { password };
  });
}

export async function deleteUserAction(userId: string, email: string) {
  return adminAction(async (admin) => {
    await deleteUser(admin.id, id.parse(userId), z.string().max(320).parse(email));
    revalidatePath("/admin", "layout");
  });
}

export async function createInviteAction(input: unknown) {
  return adminAction(async (admin) => {
    const res = await createInvite(admin.id, input as never);
    revalidatePath("/admin/invites");
    return res;
  });
}

export async function revokeInviteAction(inviteId: string) {
  return adminAction(async (admin) => {
    await revokeInvite(admin.id, id.parse(inviteId));
    revalidatePath("/admin/invites");
  });
}

export async function saveAnnouncementAction(announcementId: string | null, input: unknown) {
  return adminAction(async (admin) => {
    const saved = await saveAnnouncement(admin.id, announcementId ? id.parse(announcementId) : null, input);
    revalidatePath("/admin/announcements");
    revalidatePath("/today");
    return { id: saved };
  });
}

export async function deleteAnnouncementAction(announcementId: string) {
  return adminAction(async (admin) => {
    await deleteAnnouncement(admin.id, id.parse(announcementId));
    revalidatePath("/admin/announcements");
    revalidatePath("/today");
  });
}

export async function setAnnouncementLiveAction(announcementId: string, live: boolean) {
  return adminAction(async (admin) => {
    await setAnnouncementLive(admin.id, id.parse(announcementId), live === true);
    revalidatePath("/admin/announcements");
    revalidatePath("/today");
  }, "announcements.manage");
}

/** Empties the error log (recorded in the audit log with the number of entries removed). */
export async function clearErrorLogAction() {
  return adminAction(async (admin) => {
    const n = await clearErrorLog(admin.id);
    revalidatePath("/admin/errors");
    revalidatePath("/admin");
    return n;
  });
}

export async function saveRoleAction(roleId: string | null, input: unknown) {
  return adminAction(async (admin) => {
    const saved = await saveRole(admin.id, roleId ? id.parse(roleId) : null, input);
    revalidatePath("/admin", "layout");
    return { id: saved };
  });
}

export async function deleteRoleAction(roleId: string) {
  return adminAction(async (admin) => {
    await deleteRole(admin.id, id.parse(roleId));
    revalidatePath("/admin", "layout");
  });
}

/** Sets an account's console roles (and super administrator); its open pages pick the change up. */
export async function setUserRolesAction(userId: string, input: unknown) {
  return adminAction(async (admin) => {
    await setUserRoles(admin.id, id.parse(userId), input as never);
    refreshUser(userId);
    await publishChange(userId);
  });
}

/** How long the audit log keeps each kind of entry (站点设置). */
export async function saveAuditRetentionAction(input: unknown) {
  return adminAction(async (admin) => {
    await saveAuditRetention(admin.id, input);
    revalidatePath("/admin/settings");
    revalidatePath("/admin/audit");
  });
}

/** Turns off an account's two-step verification (lost authenticator); the account is notified. */
export async function resetUserTotpAction(userId: string) {
  return adminAction(async (admin) => {
    await resetUserTotp(admin.id, id.parse(userId));
    refreshUser(userId);
    await publishChange(userId);
  });
}
