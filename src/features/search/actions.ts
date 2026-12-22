"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { SYNONYM_LIMITS } from "@/lib/synonyms";
import { addSynonyms, removeSynonyms } from "./synonyms";

const group = z
  .array(z.string().trim().min(1).max(SYNONYM_LIMITS.word, `每个词最多 ${SYNONYM_LIMITS.word} 个字`))
  .min(2, "至少写两个意思相同的词")
  .max(SYNONYM_LIMITS.words, `一组最多 ${SYNONYM_LIMITS.words} 个词`)
  // One letter would match nearly everything.
  .refine((g) => g.every((w) => !/^[\x20-\x7e]$/.test(w)), "英文词至少 2 个字母");

export async function addSynonymsAction(input: unknown) {
  return authed(async (user) => {
    const words = group.parse(input);
    const groups = await withUser(user.id, (tx) => addSynonyms(tx, user.id, words));
    revalidatePath("/manage/settings");
    return groups;
  });
}

export async function removeSynonymsAction(input: unknown) {
  return authed(async (user) => {
    const words = z.array(z.string().max(SYNONYM_LIMITS.word)).max(SYNONYM_LIMITS.words).parse(input);
    const groups = await withUser(user.id, (tx) => removeSynonyms(tx, user.id, words));
    revalidatePath("/manage/settings");
    return groups;
  });
}
