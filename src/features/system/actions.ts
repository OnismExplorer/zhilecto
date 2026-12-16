"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { saveDeploymentMode } from "./service";

export async function saveDeploymentAction(input: unknown) {
  return authed(async (user) => {
    await saveDeploymentMode(user.id, z.enum(["private", "public"]).parse(input));
    revalidatePath("/", "layout");
  });
}
