"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { adminAction } from "@/features/admin/guard";
import { saveBackupAlert } from "./backup-monitor";
import { saveDeploymentMode } from "./service";

export async function saveDeploymentAction(input: unknown) {
  return authed(async (user) => {
    await saveDeploymentMode(user.id, z.enum(["private", "public"]).parse(input));
    revalidatePath("/", "layout");
  });
}

export async function saveBackupAlertAction(hours: number) {
  return adminAction(async (admin) => {
    await saveBackupAlert(admin.id, hours);
    revalidatePath("/admin", "layout");
  });
}
