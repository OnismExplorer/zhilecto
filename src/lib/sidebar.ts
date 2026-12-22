import { z } from "zod";

/**
 * The desktop sidebar as each account arranged it (profiles.sidebar_layout, JSON): the order of the
 * entries within their section, those hidden, and the sections folded. Entries added to the app
 * later appear at their usual place.
 */
export type SidebarLayout = { order: string[]; hidden: string[]; folded: string[] };
export const EMPTY_LAYOUT: SidebarLayout = { order: [], hidden: [], folded: [] };

const ids = z.array(z.string().max(60)).max(40);
export const sidebarSchema = z.object({ order: ids, hidden: ids, folded: ids });

export function parseSidebar(raw: string | null | undefined): SidebarLayout {
  if (!raw) return EMPTY_LAYOUT;
  try {
    const v = sidebarSchema.safeParse(JSON.parse(raw));
    return v.success ? v.data : EMPTY_LAYOUT;
  } catch {
    return EMPTY_LAYOUT;
  }
}

export const isDefaultLayout = (l: SidebarLayout) => !l.order.length && !l.hidden.length && !l.folded.length;

/** A section's entries in the chosen order; ones it does not mention follow their usual neighbour. */
export function arrange<T extends { href: string }>(items: readonly T[], order: readonly string[]): T[] {
  const out = order.map((h) => items.find((i) => i.href === h)).filter((i): i is T => !!i);
  items.forEach((item, i) => {
    if (out.includes(item)) return;
    const before = items[i - 1];
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, item);
  });
  return out;
}
