"use server";

import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { examCard, gardenCard, practiceCard, revokeCard, shareCard, sharerName, weeklyReview } from "./service";
import { buildRecap, parsePeriod } from "./recap";
import { localDateKey } from "@/lib/time";
import { award } from "@/features/points/service";
import { POINTS } from "@/features/points/catalog";

/** The share link of last week's review (created on first share, the same link afterwards). */
export async function shareWeeklyAction() {
  return authed(async (user) =>
    withUser(user.id, async (tx) => {
      const data = await weeklyReview(tx, user.id);
      if (!data) throw new ActionFailure("NOT_FOUND", "上周没有学习记录，暂时没有周报可以分享。");
      const token = await shareCard(tx, user.id, "weekly", data.from, data);
      // Sharing the week earns a little, once a week.
      await award(tx, user.id, "weekly_share", data.from, POINTS.weeklyShare);
      return { token };
    }),
  );
}

/** The share link of a month's or a year's recap ("2026-10" or "2026"). */
export async function shareRecapAction(period: string) {
  return authed(async (user) =>
    withUser(user.id, async (tx) => {
      const { tz } = await sharerName(tx, user.id);
      const p = parsePeriod(z.string().max(7).parse(period), localDateKey(tx.now, tz));
      const data = p && (await buildRecap(tx, user.id, p));
      if (!data) throw new ActionFailure("NOT_FOUND", "这段时间没有学习记录，暂时没有回顾可以分享。");
      return { token: await shareCard(tx, user.id, "recap", data.key, data) };
    }),
  );
}

export async function revokeShareAction(token: string) {
  return authed(async (user) => withUser(user.id, (tx) => revokeCard(tx, z.string().regex(/^[\w-]{16,64}$/).parse(token))));
}

/** The share link of a finished practice session. */
export async function sharePracticeAction(sessionId: string) {
  return authed(async (user) =>
    withUser(user.id, async (tx) => {
      const id = z.uuid().parse(sessionId);
      const data = await practiceCard(tx, user.id, id);
      if (!data) throw new ActionFailure("NOT_FOUND", "这次练习还没有完成的题目，暂时不能分享。");
      return { token: await shareCard(tx, user.id, "practice", id, data) };
    }),
  );
}

/** The share link of a submitted exam. */
export async function shareExamAction(examId: string) {
  return authed(async (user) =>
    withUser(user.id, async (tx) => {
      const id = z.uuid().parse(examId);
      const data = await examCard(tx, user.id, id);
      if (!data) throw new ActionFailure("NOT_FOUND", "考试还没有交卷，暂时不能分享。");
      return { token: await shareCard(tx, user.id, "exam", id, data) };
    }),
  );
}

/** The card of a practice session or an exam, to preview before sharing (creates no link). */
export async function resultCardAction(kind: "practice" | "exam", id: string) {
  return authed(
    async (user) =>
      withUser(user.id, async (tx) => {
        const ref = z.uuid().parse(id);
        const data = z.enum(["practice", "exam"]).parse(kind) === "practice" ? await practiceCard(tx, user.id, ref) : await examCard(tx, user.id, ref);
        if (!data) throw new ActionFailure("NOT_FOUND", "还没有可以分享的结果。");
        return data;
      }),
    { readOnly: true },
  );
}

const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** A month of the 拾光日历 as a card, to preview before sharing (creates no link). */
export async function gardenCardAction(month: string) {
  return authed(
    async (user) =>
      withUser(user.id, async (tx) => {
        const data = await gardenCard(tx, user.id, monthKey.parse(month));
        if (!data) throw new ActionFailure("NOT_FOUND", "这个月还没有学习记录，花园里还是空的。");
        return data;
      }),
    { readOnly: true },
  );
}

/** The share link of a month's garden; sharing it earns a little, once a month. */
export async function shareGardenAction(month: string) {
  return authed(async (user) =>
    withUser(user.id, async (tx) => {
      const key = monthKey.parse(month);
      const data = await gardenCard(tx, user.id, key);
      if (!data) throw new ActionFailure("NOT_FOUND", "这个月还没有学习记录，花园里还是空的。");
      const token = await shareCard(tx, user.id, "garden", key, data);
      await award(tx, user.id, "garden_share", key, POINTS.gardenShare);
      return { token };
    }),
  );
}
