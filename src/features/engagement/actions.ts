"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { deliverPush } from "@/lib/push";
import { setWinback } from "./winback";
import { setWeeklyNotices } from "./weekly";

const subscription = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "推送地址无效"),
  userAgent: z.string().max(300).default(""),
});

export async function reminderSettingsAction(input: unknown) {
  return authed(async (user) => {
    const d = z.object({ enabled: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "时间格式无效") }).parse(input);
    await withUser(user.id, (tx) => tx`
      UPDATE profiles SET reminder_enabled = ${d.enabled}, reminder_time = ${d.time},
        last_reminded_on = NULL, updated_at = ${tx.now}, version = version + 1
      WHERE ${tx.owner()}`);
    revalidatePath("/manage/settings");
  });
}

/** 唤回提醒 on or off. */
export async function winbackSettingsAction(enabled: unknown) {
  return authed(async (user) => {
    await setWinback(user.id, z.boolean().parse(enabled));
    revalidatePath("/manage/settings");
  });
}

/** 小组周报 / 每周挑战提醒 on or off. */
export async function weeklyNoticesAction(input: unknown) {
  return authed(async (user) => {
    await setWeeklyNotices(user.id, z.object({ groupDigest: z.boolean().optional(), challengeReminder: z.boolean().optional() }).parse(input));
    revalidatePath("/manage/settings");
  });
}

export async function subscribePushAction(input: unknown) {
  return authed(async (user) => {
    const d = subscription.parse(input);
    await withUser(user.id, async (tx) => {
      // An endpoint belongs to one browser profile: re-subscribing moves it to this account.
      const [existing] = await tx<{ id: string }[]>`SELECT id FROM push_subscriptions WHERE ${tx.owner()} AND endpoint = ${d.endpoint}`;
      if (!existing) await tx`INSERT INTO push_subscriptions (owner_id, endpoint, user_agent, created_at) VALUES (${user.id}, ${d.endpoint}, ${d.userAgent}, ${tx.now})`;
    });
  });
}

export async function unsubscribePushAction(endpoint: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => tx`DELETE FROM push_subscriptions WHERE ${tx.owner()} AND endpoint = ${z.string().max(1000).parse(endpoint)}`);
  });
}

export async function testPushAction() {
  return authed(async (user) => {
    const devices = await withUser(user.id, (tx) => tx<{ endpoint: string }[]>`SELECT endpoint FROM push_subscriptions WHERE ${tx.owner()}`);
    if (!devices.length) throw new ActionFailure("NOT_FOUND", "这个账号还没有开启通知的设备。");
    const results = await Promise.all(devices.map((d) => deliverPush(d.endpoint)));
    // Only what the push service said (host, status, reason code): never an endpoint or a token.
    return { sent: results.filter((r) => r.outcome === "sent").length, total: devices.length, problem: results.find((r) => r.problem)?.problem ?? null };
  });
}
