"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { removeFromWrongBook } from "./service";

export async function removeFromWrongBookAction(questionIds: unknown) {
  return authed(async (user) => {
    const ids = z.array(z.uuid()).min(1).max(500).parse(questionIds);
    const removed = await withUser(user.id, (tx) => removeFromWrongBook(tx, ids));
    revalidatePath("/wrong");
    return { removed };
  });
}
