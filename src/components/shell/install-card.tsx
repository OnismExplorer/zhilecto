"use client";

import Image from "next/image";
import { useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { promptInstall, useInstallState } from "@/lib/pwa/install";

const DISMISSED = "zl_install_dismissed";
const SNOOZE_MS = 30 * 86400_000;

function dismissedRecently() {
  try {
    return Date.now() - Number(window.localStorage.getItem(DISMISSED) ?? 0) < SNOOZE_MS;
  } catch {
    return false;
  }
}

const changed = new Set<() => void>();
function subscribe(listener: () => void) {
  changed.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    changed.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function dismiss() {
  try {
    window.localStorage.setItem(DISMISSED, String(Date.now()));
  } catch {}
  changed.forEach((l) => l());
}

/**
 * Offers installing 知拾 as an app (home screen icon, full screen, offline practice, reminders)
 * where the browser can: Chromium's install dialog, or the two steps on iPhone and iPad Safari.
 * Hidden once installed, where installing is impossible, and for a month after "以后再说".
 */
export function InstallCard() {
  const state = useInstallState();
  const toast = useToast();
  // Hidden while rendering on the server, which cannot know.
  const hidden = useSyncExternalStore(subscribe, dismissedRecently, () => true);
  if (hidden || (state !== "prompt" && state !== "ios")) return null;

  const install = async () => {
    if (await promptInstall()) toast({ title: "已添加到桌面", description: "以后从桌面图标打开知拾即可。", tone: "success" });
  };

  return (
    <section aria-label="安装知拾" className="animate-reveal relative flex items-start gap-4 rounded-card border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] sm:p-5">
      <Image src="/brand/app-icon-192.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-[14px] shadow-[var(--shadow-sm)]" />
      <div className="min-w-0 flex-1 pr-6">
        <h2 className="font-medium">把知拾添加到桌面</h2>
        {state === "prompt" ? (
          <>
            <p className="mt-0.5 text-sm text-ink-3">像 App 一样全屏打开，没网也能练，还能收到复习提醒。</p>
            <Button variant="primary" size="sm" className="mt-3" onClick={install}>
              <Download className="size-4" aria-hidden="true" />
              安装
            </Button>
          </>
        ) : (
          <ol className="mt-1 space-y-1 text-sm text-ink-2">
            <li className="flex items-center gap-1.5">
              1. 点底部工具栏的
              <Share className="size-4 text-pine" aria-label="分享" />
              分享按钮
            </li>
            <li className="flex items-center gap-1.5">
              2. 选择
              <SquarePlus className="size-4 text-pine" aria-hidden="true" />
              「添加到主屏幕」
            </li>
          </ol>
        )}
      </div>
      <Tooltip content="以后再说" describes={false} touch={false}>
        <button type="button" onClick={dismiss} aria-label="以后再说" className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-paper-2 hover:text-ink">
          <X className="size-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </section>
  );
}
