"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { dismissAnnouncement, restoreAnnouncement } from "./service";

export async function dismissAnnouncementAction(id: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => dismissAnnouncement(tx, z.uuid().parse(id)));
    revalidatePath("/today");
  });
}

export async function restoreAnnouncementAction(id: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => restoreAnnouncement(tx, z.uuid().parse(id)));
    revalidatePath("/today");
  });
}
