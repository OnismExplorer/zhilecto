"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { adminAction } from "@/features/admin/guard";
import { saveSiteLimits, saveUserLimits } from "./usage-report";
import { requestSharedModel, reviewSharedModel, saveModelSettings, selectModelSource } from "./model-settings";

export async function saveModelAction(input: unknown) {
  return authed(async (user) => {
    await saveModelSettings(user.id, input);
    revalidatePath("/", "layout");
  });
}
export async function selectModelAction(input: unknown) {
  return authed(async (user) => {
    await selectModelSource(user.id, z.enum(["personal", "system"]).parse(input));
    revalidatePath("/", "layout");
  });
}
export async function requestModelAction(input: unknown) {
  return authed(async (user) => {
    await requestSharedModel(user.id, z.string().parse(input));
    revalidatePath("/manage/ai/models");
  });
}
export async function reviewModelAction(input: unknown) {
  return authed(async (user) => {
    const data = z.object({ userId: z.uuid(), status: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).default("") }).parse(input);
    await reviewSharedModel(user.id, data.userId, data.status, data.note);
    revalidatePath("/", "layout");
  });
}

export async function saveSiteLimitsAction(input: unknown) {
  return adminAction(async (admin) => {
    await saveSiteLimits(admin.id, input);
    revalidatePath("/admin/ai", "layout");
  });
}
export async function saveUserLimitsAction(userId: string, input: unknown) {
  return adminAction(async (admin) => {
    await saveUserLimits(admin.id, z.uuid().parse(userId), input);
    revalidatePath("/admin", "layout");
  });
}
