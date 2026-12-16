import type { Metadata } from "next";
import { OfflineApp } from "@/features/offline/components/offline-app";

export const metadata: Metadata = { title: "离线练习" };

/**
 * The offline practice page. It is cached by the service worker and renders entirely from
 * this device's IndexedDB, so it contains no server-side user data and needs no session to load.
 */
export default function OfflinePage() {
  return <OfflineApp />;
}
