import "server-only";
import type { Tx } from "@/lib/db";
import { publicName } from "@/lib/public-name";

/** A 拍一拍 the signed-in user received in the last few minutes (what the push right after it says). */
export async function recentNudge(tx: Tx, withinMs = 10 * 60_000) {
  if (!tx.userId) return null;
  const [n] = await tx<{ groupId: string; groupName: string; displayName: string | null; email: string }[]>`
    SELECT n.group_id, g.name AS group_name, u.display_name, u.email
    FROM study_group_nudges n JOIN study_groups g ON g.id = n.group_id JOIN users u ON u.id = n.from_user
    WHERE n.to_user = ${tx.userId} AND n.created_at >= ${new Date(tx.now.getTime() - withinMs)}
    ORDER BY n.created_at DESC LIMIT 1`;
  return n ? { groupId: n.groupId, groupName: n.groupName, from: publicName(n, "一位队友") } : null;
}
