"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { deleteAttachments } from "./service";
import { localizeExternalImages } from "./localize";

export async function deleteAttachmentsAction(ids: unknown, force: unknown) {
  return authed(async (user) => {
    const list = z.array(z.uuid()).max(500).parse(ids);
    const n = await withUser(user.id, (tx) => deleteAttachments(tx, list, force === true));
    revalidatePath("/manage/attachments");
    return { deleted: n };
  });
}

export async function localizeImagesAction() {
  return authed(async (user) => {
    const res = await localizeExternalImages(user.id);
    revalidatePath("/manage/attachments");
    return res;
  });
}
