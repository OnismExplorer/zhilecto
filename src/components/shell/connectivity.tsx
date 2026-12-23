"use client";

import { WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

/** Shown while the browser reports no network; edits stay in local drafts until saved. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-[max(env(safe-area-inset-top),8px)]">
      <div className="flex items-center gap-2 rounded-full border border-hard/25 bg-hard-soft px-4 py-2 text-sm text-hard shadow-card animate-reveal">
        <WifiOff className="size-4" aria-hidden="true" />
        网络已断开：输入会保存在本机草稿，恢复联网后再提交。
        <a href="/offline" className="font-medium underline underline-offset-2">
          离线练习
        </a>
      </div>
    </div>
  );
}

/**
 * Revalidates server data when the tab becomes visible again after a while, or when the
 * network comes back — so another device's changes show up without a manual reload.
 */
export function RefreshOnFocus({ minHiddenMs = 30_000 }: { minHiddenMs?: number }) {
  const router = useRouter();
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current > minHiddenMs) {
        hiddenAt.current = null;
        router.refresh();
      }
    };
    const onOnline = () => router.refresh();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [router, minHiddenMs]);
  return null;
}

/**
 * Live updates: listens to this account's change stream (Server-Sent Events) and refreshes the
 * page's server data when something changed on another device or tab. Unsaved input in client
 * components is kept — a refresh only re-renders server data. Hidden tabs refresh when shown.
 */
export function LiveRefresh({ siteOnly = false }: { /** Only for news about the site (维护模式): exams, practice, focus pages. */ siteOnly?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stale = false;
    const refresh = () => {
      if (document.visibilityState === "hidden") {
        stale = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 600);
    };
    const source = new EventSource("/api/events");
    if (!siteOnly) source.addEventListener("change", refresh);
    source.addEventListener("site", refresh);
    const onVisible = () => {
      if (document.visibilityState === "visible" && stale) {
        stale = false;
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      source.close();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, siteOnly]);
  return null;
}
