"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { publishChange } from "@/lib/realtime";
import { withSystem } from "@/lib/db";
import {
  createGroup,
  deleteGroup,
  groupInput,
  groupMemberIds,
  joinGroup,
  leaveGroup,
  nudgeMember,
  removeGroupMember,
  setGroupInvite,
  setGroupNudgesMuted,
  updateGroup,
} from "./service";

const id = z.uuid();
const token = z.string().regex(/^[\w-]{16,64}$/);

const done = (groupId?: string) => {
  revalidatePath("/groups");
  if (groupId) revalidatePath(`/groups/${groupId}`);
};

/** Teammates looking at the group see the change live. */
async function refreshTeam(userId: string, groupId: string) {
  const ids = await groupMemberIds(userId, groupId).catch(() => []);
  await publishChange(ids.filter((m) => m !== userId));
}

export async function createGroupAction(input: unknown) {
  return authed(async (user) => {
    const g = await createGroup(user.id, groupInput.parse(input));
    done();
    return g;
  });
}

export async function joinGroupAction(inviteToken: string, nickname = "") {
  return authed(async (user) => {
    const name = z.string().trim().max(50, "昵称最多 50 字").parse(nickname);
    const g = await joinGroup(user.id, token.parse(inviteToken));
    // 昵称 chosen while joining (what teammates see instead of 成员 N).
    if (name && !user.displayName) {
      await withSystem((tx) => tx`UPDATE users SET display_name = ${name} WHERE id = ${user.id}`);
      revalidatePath("/", "layout");
    }
    await publishChange(g.others);
    done(g.id);
    return { id: g.id };
  });
}

export async function updateGroupAction(groupId: string, input: unknown) {
  return authed(async (user) => {
    await updateGroup(user.id, id.parse(groupId), groupInput.parse(input));
    await refreshTeam(user.id, groupId);
    done(groupId);
  });
}

export async function setGroupInviteAction(groupId: string, open: boolean) {
  return authed(async (user) => {
    const r = await setGroupInvite(user.id, id.parse(groupId), z.boolean().parse(open));
    await refreshTeam(user.id, groupId);
    done(groupId);
    return r;
  });
}

export async function removeGroupMemberAction(groupId: string, memberId: string) {
  return authed(async (user) => {
    await refreshTeam(user.id, groupId);
    await removeGroupMember(user.id, id.parse(groupId), id.parse(memberId));
    done(groupId);
  });
}

export async function leaveGroupAction(groupId: string) {
  return authed(async (user) => {
    await refreshTeam(user.id, groupId);
    await leaveGroup(user.id, id.parse(groupId));
    done(groupId);
  });
}

export async function deleteGroupAction(groupId: string) {
  return authed(async (user) => {
    const others = await deleteGroup(user.id, id.parse(groupId));
    await publishChange(others);
    done(groupId);
  });
}

export async function setGroupNudgesMutedAction(groupId: string, muted: boolean) {
  return authed(async (user) => {
    await setGroupNudgesMuted(user.id, id.parse(groupId), z.boolean().parse(muted));
    done(groupId);
  });
}

export async function nudgeAction(groupId: string, memberId: string) {
  return authed(async (user) => {
    const r = await nudgeMember(user.id, id.parse(groupId), id.parse(memberId));
    await publishChange(memberId);
    done(groupId);
    return r;
  });
}
