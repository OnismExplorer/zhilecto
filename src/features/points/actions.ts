"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { DEFAULT_TIMEZONE, localDateKey, zonedTime } from "@/lib/time";
import { WEAR_KINDS, type WearKind } from "./catalog";
import { reasonLabel } from "./labels";
import { pointLedger, redeem, wear, type LedgerPage, type LedgerQuery } from "./service";

export async function redeemAction(itemId: string) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => redeem(tx, user.id, z.string().max(40).parse(itemId)));
    revalidatePath("/points");
    revalidatePath("/", "layout");
    return res;
  });
}

export async function wearAction(kind: WearKind, value: string) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => wear(tx, user.id, z.enum(WEAR_KINDS).parse(kind), z.string().max(40).parse(value)));
    revalidatePath("/points");
    revalidatePath("/", "layout");
  });
}

export type PointHistoryLine = { label: string; day: string; time: string; delta: number };
export type PointHistoryPage = Omit<LedgerPage, "rows"> & { lines: PointHistoryLine[] };

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const ledgerQuery = z.object({
  kind: z.enum(["all", "in", "out"]),
  from: dayKey,
  to: dayKey,
  page: z.number().int().min(1).max(10_000),
  pageSize: z.number().int().min(5).max(100),
});

/** 积分明细, read when its dialog opens or its filters change: each line in words, in the account's zone. */
export async function pointHistoryAction(query: LedgerQuery) {
  return authed(
    (user) =>
      withUser(user.id, async (tx): Promise<PointHistoryPage> => {
        const q = ledgerQuery.parse(query);
        const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
        const tz = p?.timezone ?? DEFAULT_TIMEZONE;
        const { rows, ...totals } = await pointLedger(tx, user.id, tz, q);
        return {
          ...totals,
          lines: rows.map((h) => {
            const { hour, minute } = zonedTime(h.createdAt, tz);
            return { label: reasonLabel(h.reason, h.ref), day: localDateKey(h.createdAt, tz), time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, delta: h.delta };
          }),
        };
      }),
    { readOnly: true },
  );
}
