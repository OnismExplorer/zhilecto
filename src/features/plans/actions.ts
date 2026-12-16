"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { createPlan, deletePlan, planInput, setPlanStatus, updatePlan } from "./service";
import { retroInput, saveRetro } from "./retro";

const id = z.uuid();

export async function createPlanAction(input: unknown) {
  return authed(async (user) => {
    const data = planInput.parse(input);
    const row = await withUser(user.id, (tx) => createPlan(tx, user.id, data));
    revalidatePath("/", "layout");
    return row;
  });
}

export async function updatePlanAction(planId: string, version: number, input: unknown) {
  return authed(async (user) => {
    const data = planInput.parse(input);
    const res = await withUser(user.id, (tx) => updatePlan(tx, user.id, id.parse(planId), z.number().int().parse(version), data));
    revalidatePath("/", "layout");
    return res;
  });
}

export async function setPlanStatusAction(planId: string, status: "active" | "archived") {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setPlanStatus(tx, id.parse(planId), z.enum(["active", "archived"]).parse(status)));
    revalidatePath("/", "layout");
  });
}

export async function deletePlanAction(planId: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => deletePlan(tx, id.parse(planId)));
    revalidatePath("/", "layout");
  });
}

/** 面试复盘: the questions asked go into the library; the plan is archived. */
export async function saveRetroAction(planId: string, input: unknown) {
  return authed(async (user) => {
    const data = retroInput.parse(input);
    const res = await withUser(user.id, (tx) => saveRetro(tx, user.id, id.parse(planId), data));
    revalidatePath("/today");
    revalidatePath("/plans");
    revalidatePath(`/plans/${planId}`);
    return res;
  });
}
