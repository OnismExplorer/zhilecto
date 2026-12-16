"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { markTourSeen, resetTours, TOUR_ID } from "./service";

/** A guide was finished or skipped: it is not shown again on any device. */
export async function markTourSeenAction(id: string) {
  return authed(async (user) => withUser(user.id, (tx) => markTourSeen(tx, user.id, z.string().regex(TOUR_ID).parse(id))), { readOnly: true });
}

/** Shows every guide again, each the next time its part of the app is used. */
export async function resetToursAction() {
  return authed(async (user) => {
    await withUser(user.id, (tx) => resetTours(tx, user.id));
    revalidatePath("/", "layout");
  });
}
