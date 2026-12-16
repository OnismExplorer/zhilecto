"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { restoreKnowledgeRevision, restoreQuestionRevision } from "./restore";

const id = z.uuid();
const version = z.number().int();

export async function restoreRevisionAction(kind: "question" | "knowledge", itemId: string, revisionId: string, expectedVersion: number) {
  return authed(async (user) => {
    const item = id.parse(itemId);
    const rev = id.parse(revisionId);
    const v = version.parse(expectedVersion);
    const res = await withUser(user.id, (tx) =>
      z.enum(["question", "knowledge"]).parse(kind) === "question" ? restoreQuestionRevision(tx, user.id, item, rev, v) : restoreKnowledgeRevision(tx, user.id, item, rev, v),
    );
    revalidatePath("/", "layout");
    return { version: res.version };
  });
}
