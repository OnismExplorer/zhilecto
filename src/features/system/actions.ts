"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { adminAction } from "@/features/admin/guard";
import { publishToAll } from "@/lib/realtime";
import { saveBackupAlert } from "./backup-monitor";
import { maintenanceInput, saveMaintenance } from "./maintenance";
import { saveDeploymentMode } from "./service";

export async function saveDeploymentAction(input: unknown) {
  return authed(async (user) => {
    await saveDeploymentMode(user.id, z.enum(["private", "public"]).parse(input));
    revalidatePath("/", "layout");
  });
}

export async function saveMaintenanceAction(input: unknown) {
  return adminAction(async (admin) => {
    const res = await saveMaintenance(admin.id, maintenanceInput.parse(input));
    revalidatePath("/", "layout");
    // Pages open anywhere show (or drop) the banner now, and paused exams go on.
    await publishToAll();
    return res;
  }, "settings.manage");
}

export async function saveBackupAlertAction(hours: number) {
  return adminAction(async (admin) => {
    await saveBackupAlert(admin.id, hours);
    revalidatePath("/admin", "layout");
  });
}
