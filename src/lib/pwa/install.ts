"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether this browser can install the app, and how. Chromium browsers fire `beforeinstallprompt`
 * (often before the page that offers installing is open, so it is caught here, when the app shell
 * loads); Safari on iPhone and iPad has no prompt, only 分享 → 添加到主屏幕.
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
export type InstallState = "installed" | "prompt" | "ios" | "unavailable";

let deferred: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // offered from the page instead of the browser's own mini bar
    deferred = event as InstallEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Safari on iOS / iPadOS (iPadOS reports itself as a Mac with touch); not the in-app browsers that cannot install. */
function iosSafari() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|MicroMessenger|QQ\//i.test(ua);
}

function current(): InstallState {
  if (installed || standalone()) return "installed";
  // WeChat (and the mini program's web-view) cannot install web apps.
  if (/MicroMessenger|miniProgram/i.test(navigator.userAgent)) return "unavailable";
  if (deferred) return "prompt";
  return iosSafari() ? "ios" : "unavailable";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
  };
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, current, () => "unavailable");
}

/** Shows the browser's install dialog; true when the person accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null; // a prompt can be shown once
  notify();
  await event.prompt();
  return (await event.userChoice).outcome === "accepted";
}
