"use server";

import { authed } from "@/lib/action";
import { createHandoff } from "./handoff";

/**
 * A one-time ticket the website passes to a native mini program page (import and export, WeChat
 * binding, sharing) so that page is signed in as the same user without asking again.
 */
export async function nativeTicketAction() {
  return authed((user) => createHandoff(user.id, "native"), { readOnly: true });
}
