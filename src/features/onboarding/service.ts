import "server-only";
import type { Tx } from "@/lib/db";

/**
 * First-run guides the account has seen (or skipped): their ids, comma-separated in
 * profiles.tours_seen. "*" marks an account from before the guides, which never shows them
 * unless asked to again (设置 → 外观与阅读).
 */
export const TOUR_ID = /^[a-z][a-z0-9-]{0,30}$/;

export function parseSeen(raw: string | null | undefined): string[] {
  return (raw ?? "").split(",").filter(Boolean);
}

export async function markTourSeen(tx: Tx, ownerId: string, id: string) {
  const [p] = await tx<{ toursSeen: string }[]>`SELECT tours_seen FROM profiles WHERE owner_id = ${ownerId}${tx.forUpdate()}`;
  const seen = parseSeen(p?.toursSeen);
  if (seen.includes("*") || seen.includes(id)) return;
  const next = [...seen, id].join(",");
  // Bounded by the column: the oldest ids give way (there are far fewer guides than that).
  const value = next.length > 400 ? next.slice(next.length - 400).replace(/^[^,]*,/, "") : next;
  await tx`UPDATE profiles SET tours_seen = ${value} WHERE owner_id = ${ownerId}`;
}

export async function resetTours(tx: Tx, ownerId: string) {
  await tx`UPDATE profiles SET tours_seen = '' WHERE owner_id = ${ownerId}`;
}
