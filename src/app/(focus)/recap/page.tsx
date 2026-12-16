import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { sharerName } from "@/features/share/service";
import { lastMonth } from "@/features/share/recap";

/** The recap first offered: last month's. */
export default async function RecapIndex() {
  const user = await requireUser();
  const today = await withUser(user.id, async (tx) => localDateKey(tx.now, (await sharerName(tx, user.id)).tz));
  redirect(`/recap/${lastMonth(today)}`);
}
