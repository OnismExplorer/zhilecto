"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withAdmin, withUser } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { isAdministrator } from "@/features/system/service";
import { searchQuestionsForPicker } from "@/features/questions/service";
import { publishChange } from "@/lib/realtime";
import {
  bankMemberIds,
  bankInput,
  bankQuestionInput,
  createBank,
  deleteBank,
  joinByInvite,
  publishToBank,
  removeMember,
  saveBankQuestion,
  officialInput,
  setBankLink,
  setBankOfficial,
  setBankQuestionArchived,
  setMemberRole,
  subscribe,
  syncSubscription,
  unsubscribe,
  updateBank,
} from "./service";

const id = z.uuid();
const done = (bankId?: string) => {
  revalidatePath("/banks");
  if (bankId) revalidatePath(`/banks/${bankId}`);
};

/** Collaborators looking at the bank see edits live. */
async function notifyMembers(userId: string, bankId: string) {
  const ids = await withUser(userId, (tx) => bankMemberIds(tx, bankId)).catch(() => []);
  await publishChange(ids.filter((m) => m !== userId));
}

export async function createBankAction(input: unknown) {
  return authed(async (user) => {
    const b = await withUser(user.id, (tx) => createBank(tx, user.id, bankInput.parse(input)));
    done();
    return b;
  });
}

export async function updateBankAction(bankId: string, version: number, input: unknown) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => updateBank(tx, id.parse(bankId), z.number().int().parse(version), bankInput.parse(input)));
    done(bankId);
  });
}

export async function deleteBankAction(bankId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deleteBank(tx, id.parse(bankId)));
    done();
  });
}

export async function setBankLinkAction(bankId: string, kind: "share" | "invite", enabled: boolean) {
  return authed(async (user) => {
    const token = await withUser(user.id, (tx) => setBankLink(tx, id.parse(bankId), z.enum(["share", "invite"]).parse(kind), z.boolean().parse(enabled)));
    done(bankId);
    return { token };
  });
}

export async function setMemberRoleAction(bankId: string, userId: string, role: "editor" | "viewer") {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setMemberRole(tx, id.parse(bankId), id.parse(userId), z.enum(["editor", "viewer"]).parse(role)));
    done(bankId);
  });
}

export async function removeMemberAction(bankId: string, userId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => removeMember(tx, id.parse(bankId), id.parse(userId)));
    done(bankId);
  });
}

export async function joinByInviteAction(token: string) {
  return authed(async (user) => {
    const b = await joinByInvite(user.id, z.string().min(16).max(64).parse(token));
    done(b.id);
    return b;
  });
}

export async function saveBankQuestionAction(bankId: string, input: unknown, existing?: { id: string; version: number }) {
  return authed(async (user) => {
    const data = bankQuestionInput.parse(input);
    const ex = existing ? z.object({ id: z.uuid(), version: z.number().int() }).parse(existing) : undefined;
    const res = await withUser(user.id, (tx) => saveBankQuestion(tx, id.parse(bankId), data, ex));
    done(bankId);
    await notifyMembers(user.id, bankId);
    return res;
  });
}

export async function archiveBankQuestionAction(bankId: string, questionId: string, archived: boolean) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setBankQuestionArchived(tx, id.parse(bankId), id.parse(questionId), z.boolean().parse(archived)));
    done(bankId);
    await notifyMembers(user.id, bankId);
  });
}

export async function publishToBankAction(bankId: string, questionIds: unknown) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => publishToBank(tx, id.parse(bankId), z.array(z.uuid()).max(200).parse(questionIds)));
    done(bankId);
    await notifyMembers(user.id, bankId);
    return res;
  });
}

export async function searchMyQuestionsAction(q: string) {
  return authed(async (user) => withUser(user.id, (tx) => searchQuestionsForPicker(tx, z.string().max(100).parse(q))), { readOnly: true });
}

export async function subscribeAction(ref: { bankId?: string; token?: string }) {
  return authed(async (user) => {
    const res = await subscribe(user.id, ref.token ? { token: z.string().min(16).max(64).parse(ref.token) } : { bankId: id.parse(ref.bankId) });
    done(res.bankId);
    revalidatePath("/questions");
    return res;
  });
}

export async function syncSubscriptionAction(bankId: string, overwriteLocal = false) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => syncSubscription(tx, user.id, id.parse(bankId), z.boolean().parse(overwriteLocal)));
    done(bankId);
    revalidatePath("/questions");
    return res;
  });
}

export async function unsubscribeAction(bankId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => unsubscribe(tx, id.parse(bankId)));
    done(bankId);
  });
}

/** Administrators list one of their banks in the 题库广场 (or take it out). */
export async function setBankOfficialAction(bankId: string, input: unknown) {
  return authed(async (user) => {
    if (!(await withAdmin((tx) => isAdministrator(tx, user.id)))) throw new ActionFailure("FORBIDDEN", "只有超级管理员可以设置官方题库。");
    await withUser(user.id, (tx) => setBankOfficial(tx, id.parse(bankId), officialInput.parse(input)));
    done(bankId);
    revalidatePath("/today");
  });
}
