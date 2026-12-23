"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { MERGE_MAX, markDistinct, mergeQuestions } from "./service";

export async function mergeQuestionsAction(input: unknown) {
  return authed(async (user) => {
    const { keep, others } = z.object({ keep: z.uuid(), others: z.array(z.uuid()).min(1).max(MERGE_MAX) }).parse(input);
    const res = await withUser(user.id, (tx) => mergeQuestions(tx, user.id, keep, others));
    revalidatePath("/", "layout");
    return res;
  });
}

export async function markDistinctAction(input: unknown) {
  return authed(async (user) => {
    const { ids, one } = z.object({ ids: z.array(z.uuid()).min(2).max(MERGE_MAX), one: z.uuid().optional() }).parse(input);
    await withUser(user.id, (tx) => markDistinct(tx, user.id, ids, one));
    revalidatePath("/manage/duplicates");
  });
}
