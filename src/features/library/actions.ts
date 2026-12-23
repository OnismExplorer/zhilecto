"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { TRASH_KINDS } from "@/lib/trash";
import { tagName, topicName } from "@/lib/validation/schemas";
import { bulkUpdate } from "./bulk";

const bulkInput = z.object({
  kind: z.enum(TRASH_KINDS),
  ids: z.array(z.uuid()).min(1, "请先选择内容").max(500),
  change: z.discriminatedUnion("op", [
    z.object({ op: z.enum(["archive", "unarchive", "star", "unstar", "delete"]) }),
    z.object({ op: z.literal("topic"), topic: topicName }),
    z.object({ op: z.literal("addTags"), tags: z.array(tagName.refine((t) => t.length > 0)).min(1).max(10) }),
    z.object({ op: z.literal("removeTags"), tags: z.array(z.string().trim().min(1).max(30)).min(1).max(10) }),
  ]),
});

export async function bulkAction(input: unknown) {
  return authed(async (user) => {
    const { kind, ids, change } = bulkInput.parse(input);
    const changed = await withUser(user.id, (tx) => bulkUpdate(tx, user.id, kind, ids, change));
    revalidatePath(kind === "question" ? "/questions" : "/knowledge");
    return { changed };
  });
}
