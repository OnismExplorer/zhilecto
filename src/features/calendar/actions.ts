"use server";

import { revalidatePath } from "next/cache";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { closeCalendar, openCalendar, saveCalendarOptions } from "./service";

/** Opens the feed, or gives it a new address (the old one stops working). */
export async function openCalendarAction() {
  return authed(async (user) => {
    const { token } = await withUser(user.id, (tx) => openCalendar(tx, user.id));
    revalidatePath("/manage/settings");
    return { token };
  });
}

export async function closeCalendarAction() {
  return authed(async (user) => {
    await withUser(user.id, (tx) => closeCalendar(tx));
    revalidatePath("/manage/settings");
  });
}

export async function calendarOptionsAction(input: unknown) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => saveCalendarOptions(tx, input));
    revalidatePath("/manage/settings");
  });
}
