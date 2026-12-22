"use server";

import { revalidatePath } from "next/cache";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { isDefaultLayout, sidebarSchema } from "@/lib/sidebar";

/** Keeps how the desktop sidebar is arranged with the account (every computer shows the same). */
export async function saveSidebarAction(input: unknown) {
  return authed(async (user) => {
    const layout = sidebarSchema.parse(input);
    const value = isDefaultLayout(layout) ? null : JSON.stringify(layout);
    await withUser(user.id, (tx) => tx`
      INSERT INTO profiles (owner_id, sidebar_layout) VALUES (${user.id}, ${value})
      ON CONFLICT (owner_id) DO UPDATE SET sidebar_layout = EXCLUDED.sidebar_layout, updated_at = ${tx.now}`);
    revalidatePath("/", "layout");
  });
}
