"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { currentSessionToken, hashSessionToken } from "@/lib/auth/session";
import { removeAvatar, saveAvatar } from "./avatar";
import { revokeOtherSessions, revokeSessionById } from "./sessions";

/** Signs one of this account's other devices out. */
export async function revokeDeviceAction(sessionId: string) {
  return authed(async (user) => {
    const token = await currentSessionToken();
    const n = await revokeSessionById(user.id, z.uuid().parse(sessionId));
    if (!n) throw new ActionFailure("NOT_FOUND", "这台设备已经退出了。");
    revalidatePath("/manage/settings/account");
    return { current: false, token: Boolean(token) };
  });
}

export async function revokeOtherDevicesAction() {
  return authed(async (user) => {
    const token = await currentSessionToken();
    if (!token) throw new ActionFailure("UNAUTHENTICATED", "登录已过期，请重新登录。");
    const n = await revokeOtherSessions(user.id, hashSessionToken(token));
    revalidatePath("/manage/settings/account");
    return { signedOut: n };
  });
}

export async function uploadAvatarAction(form: FormData) {
  return authed(async (user) => {
    const file = form.get("avatar");
    if (!(file instanceof File)) throw new ActionFailure("VALIDATION", "请选择一张图片。");
    const url = await saveAvatar(user.id, new Uint8Array(await file.arrayBuffer()));
    revalidatePath("/", "layout");
    return { url };
  });
}

export async function removeAvatarAction() {
  return authed(async (user) => {
    await removeAvatar(user.id);
    revalidatePath("/", "layout");
  });
}
