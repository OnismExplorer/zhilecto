"use server";

import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { publishChange } from "@/lib/realtime";
import { getEngagement } from "@/features/engagement/service";
import { syncAchievements } from "@/features/achievements/service";
import { awardsSince, settleDailyPoints } from "@/features/points/service";
import { rewardNote, type RewardNote } from "@/features/points/labels";

/**
 * Settles what study has earned (the day's goal and bloom, sunny weeks, streak milestones,
 * achievements) and returns what was earned since `since` (the `at` of the previous call), for the
 * reward toast. Without `since` it only marks where the account is (nothing old is replayed).
 */
export async function settleRewardsAction(since: string | null) {
  return authed(
    async (user) => {
      const from = z.iso.datetime().nullable().parse(since);
      const res = await withUser(user.id, async (tx) => {
        const e = await getEngagement(tx, user.id, 14);
        await settleDailyPoints(tx, user.id, e);
        await syncAchievements(tx, user.id, e);
        const rows = from ? await awardsSince(tx, user.id, new Date(from)) : [];
        const rewards: RewardNote[] = rows.map(rewardNote);
        return { at: tx.now.toISOString(), rewards };
      });
      // Earned something: the account's other pages refresh their balance.
      if (res.rewards.length) await publishChange(user.id);
      return res;
    },
    { readOnly: true },
  );
}
