"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { deleteRead, markRead } from "./service";

/** Marks the given notifications (or all of them) read. */
export async function markNotificationsReadAction(ids?: string[]) {
  return authed(async (user) => {
    const list = ids === undefined ? undefined : z.array(z.uuid()).max(200).parse(ids);
    const n = await withUser(user.id, (tx) => markRead(tx, list));
    revalidatePath("/", "layout");
    return { read: n };
  });
}

export async function clearReadNotificationsAction() {
  return authed(async (user) => {
    const n = await withUser(user.id, (tx) => deleteRead(tx));
    revalidatePath("/notifications");
    return { deleted: n };
  });
}
