"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { startChallenge } from "./service";

export async function startChallengeAction(week: string, track: string) {
  return authed(async (user) => {
    const r = await startChallenge(user.id, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(week), z.string().max(20).parse(track));
    revalidatePath("/challenge");
    revalidatePath("/exams");
    return r;
  });
}
