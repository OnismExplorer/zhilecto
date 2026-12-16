"use client";

import { useEffect, useState } from "react";
import { CloudUpload } from "lucide-react";
import { rememberUser, syncQueue } from "@/lib/offline/store";
// Catches the browser's install offer as soon as the shell loads (see InstallCard).
import "@/lib/pwa/install";

/** Registers the service worker (production builds) and refreshes the cached offline page. */
export function useServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => (reg.active ?? reg.waiting ?? reg.installing)?.postMessage({ type: "refresh-shell" }))
      .catch(() => {});
  }, []);
}

/**
 * Remembers the signed-in user for the offline page and uploads ratings made offline as soon
 * as the device is online (on load and when the connection returns).
 */
export function OfflineSync({ user }: { user: { id: string; displayName: string | null } }) {
  useServiceWorker();
  const [synced, setSynced] = useState<{ applied: number; failed: number } | null>(null);
  useEffect(() => {
    rememberUser(user);
    const run = () =>
      void syncQueue(user.id).then((r) => {
        if (r && (r.applied || r.failed)) setSynced(r);
      });
    run();
    window.addEventListener("online", run);
    return () => window.removeEventListener("online", run);
  }, [user]);
  if (!synced) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-3 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm shadow-float animate-reveal">
      <CloudUpload className="size-4 text-pine" aria-hidden="true" />
      已同步 {synced.applied} 条离线自评{synced.failed ? `，${synced.failed} 条需要查看` : ""}
      {synced.failed > 0 && (
        <a href="/offline" className="font-medium text-pine hover:underline">
          查看
        </a>
      )}
      <button type="button" onClick={() => setSynced(null)} className="ml-1 text-ink-3 hover:text-ink" aria-label="关闭">
        ×
      </button>
    </div>
  );
}
