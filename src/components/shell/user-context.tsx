"use client";

import { createContext, useContext, type ReactNode } from "react";

export type ClientUser = {
  id: string;
  email: string;
  displayName: string | null;
  /** Uploaded picture (or GitHub's); null shows the initial. */
  avatarUrl?: string | null;
  /** Avatar frame bought with points ("" none, "sun", "pine"). */
  avatarFrame?: string;
  /** The glass of 今日 ("" the house jade; see GLASS_SKINS). */
  glassSkin?: string;
  /** What the 拾光日历 grows ("" the house plant; see PLANT_KINDS). */
  plantKind?: string;
  /** First-run guides seen or skipped (comma-separated ids; "*" all). Absent: none shown here. */
  toursSeen?: string;
};

const UserContext = createContext<ClientUser | null>(null);

export function UserProvider({ user, children }: { user: ClientUser; children: ReactNode }) {
  return <UserContext value={user}>{children}</UserContext>;
}

export function useUser(): ClientUser {
  const user = useContext(UserContext);
  if (!user) throw new Error("useUser must be used inside UserProvider");
  return user;
}

/** The signed-in user, or null outside a UserProvider (e.g. the offline page). */
export function useOptionalUser(): ClientUser | null {
  return useContext(UserContext);
}
