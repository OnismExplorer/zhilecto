"use server";

import { revalidatePath } from "next/cache";
import { ActionFailure, authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { isValidTimeZone } from "@/lib/time";
import { settingsInput } from "@/lib/validation/schemas";

export async function saveSettingsAction(input: unknown) {
  return authed(async (user) => {
    const data = settingsInput.parse(input);
    if (!isValidTimeZone(data.timezone)) {
      throw new ActionFailure("VALIDATION", "时区无效。", { fieldErrors: { timezone: "请选择有效的时区" } });
    }
    // Changing the display time zone never recomputes existing due times (GOAL §8.1).
    await withUser(user.id, (tx) => tx`
      INSERT INTO profiles (owner_id, timezone, daily_new_limit, daily_goal) VALUES (${user.id}, ${data.timezone}, ${data.dailyNewLimit}, ${data.dailyGoal ?? 10})
      ON CONFLICT (owner_id) DO UPDATE SET timezone = EXCLUDED.timezone, daily_new_limit = EXCLUDED.daily_new_limit,
        daily_goal = ${data.dailyGoal === undefined ? tx`profiles.daily_goal` : tx`EXCLUDED.daily_goal`},
        updated_at = ${tx.now}, version = profiles.version + 1`);
    revalidatePath("/", "layout");
  });
}
