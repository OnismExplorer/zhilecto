"use server";

import { setWinback, validUnsubscribe } from "./winback";

export type UnsubscribeState = { done?: boolean; error?: string };

/** The unsubscribe page's button (opening the page alone changes nothing, so mail scanners don't). */
export async function unsubscribeAction(_: UnsubscribeState, form: FormData): Promise<UnsubscribeState> {
  const userId = validUnsubscribe({ u: form.get("u"), s: form.get("s") });
  if (!userId) return { error: "链接无效，请在「设置 → 每日提醒」中关闭。" };
  await setWinback(userId, false);
  return { done: true };
}
