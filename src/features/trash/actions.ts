"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { TRASH_KINDS } from "@/lib/trash";
import { emptyTrash, moveToTrash, purgeTrash, restoreFromTrash } from "./service";

const input = z.object({ kind: z.enum(TRASH_KINDS), ids: z.array(z.uuid()).min(1, "请先选择内容").max(500) });

const change = (raw: unknown, run: typeof moveToTrash) =>
  authed(async (user) => {
    const { kind, ids } = input.parse(raw);
    const changed = await withUser(user.id, (tx) => run(tx, kind, ids));
    revalidatePath("/", "layout");
    return { changed };
  });

export async function trashAction(raw: unknown) {
  return change(raw, moveToTrash);
}

export async function restoreTrashAction(raw: unknown) {
  return change(raw, restoreFromTrash);
}

export async function purgeTrashAction(raw: unknown) {
  return change(raw, purgeTrash);
}

export async function emptyTrashAction() {
  return authed(async (user) => {
    const changed = await withUser(user.id, emptyTrash);
    revalidatePath("/", "layout");
    return { changed };
  });
}
