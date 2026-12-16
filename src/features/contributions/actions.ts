"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { withAdmin, withUser } from "@/lib/db";
import { hasPermission } from "@/features/admin/actor";
import { publishChange } from "@/lib/realtime";
import { bankMemberIds } from "@/features/banks/service";
import { approveContribution, contribute, contributeInput, rejectContribution, withdrawContribution } from "./service";

export async function contributeAction(input: unknown) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => contribute(tx, user.id, contributeInput.parse(input)));
    revalidatePath("/contributions");
    return res;
  });
}

export async function withdrawContributionAction(id: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => withdrawContribution(tx, z.uuid().parse(id)));
    revalidatePath("/contributions");
  });
}

async function requireAdmin(userId: string) {
  if (!(await withAdmin((tx) => hasPermission(tx, userId, "contributions.review")))) throw new ActionFailure("FORBIDDEN", "只有有「投稿审核」权限的管理员可以审核投稿。");
}

export async function approveContributionAction(id: string, reviewNote = "") {
  return authed(async (user) => {
    await requireAdmin(user.id);
    const res = await withAdmin((tx) => approveContribution(tx, user.id, z.uuid().parse(id), z.string().max(500).parse(reviewNote)));
    revalidatePath("/admin/contributions");
    // The bank's readers pick the new question up (their pages refresh and sync).
    const [c] = await withAdmin((tx) => tx<{ bankId: string }[]>`SELECT bank_id FROM bank_contributions WHERE id = ${id}`);
    if (c) await publishChange([res.ownerId, ...(await withAdmin((tx) => bankMemberIds(tx, c.bankId)).catch(() => []))]);
    return { points: res.points };
  });
}

export async function rejectContributionAction(id: string, reviewNote: string) {
  return authed(async (user) => {
    await requireAdmin(user.id);
    const [c] = await withAdmin((tx) => tx<{ ownerId: string }[]>`SELECT owner_id FROM bank_contributions WHERE id = ${id}`);
    await withAdmin((tx) => rejectContribution(tx, user.id, z.uuid().parse(id), z.string().max(500).parse(reviewNote)));
    revalidatePath("/admin/contributions");
    if (c) await publishChange(c.ownerId);
  });
}
