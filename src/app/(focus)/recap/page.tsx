import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { sharerName } from "@/features/share/service";
import { recapPeriods } from "@/features/share/recap";
import { defaultRecapMonth } from "@/features/share/recap-text";

/** The recap first offered: last month's, or this month's when only this month has study so far. */
export default async function RecapIndex() {
  const user = await requireUser();
  const month = await withUser(user.id, async (tx) => {
    const today = localDateKey(tx.now, (await sharerName(tx, user.id)).tz);
    return defaultRecapMonth(today, (await recapPeriods(tx)).months);
  });
  redirect(`/recap/${month}`);
}
