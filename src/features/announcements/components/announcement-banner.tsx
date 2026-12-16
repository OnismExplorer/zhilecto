"use client";

import { clsx } from "clsx";
import { Info, Megaphone, PartyPopper, X } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { callAction } from "@/lib/result";
import { dismissAnnouncementAction } from "../actions";

export type BannerAnnouncement = { id: string; title: string; body: string; tone: "info" | "success" | "warning"; dismissible: boolean };

const TONE = {
  info: { icon: Info, cls: "border-sky/40 bg-[color-mix(in_oklab,var(--sky)_12%,var(--surface))]", label: "通知" },
  success: { icon: PartyPopper, cls: "border-pine/25 bg-pine-soft", label: "好消息" },
  warning: { icon: Megaphone, cls: "border-sun/50 bg-sun-soft", label: "提醒" },
};

/**
 * Site announcements at the top of 今日; closing one hides it on every device of this account. Those
 * an administrator made impossible to close have no close button and stay until they end.
 */
export function AnnouncementBanners({ items }: { items: BannerAnnouncement[] }) {
  const [shown, hide] = useOptimistic(items, (list, id: string) => list.filter((a) => a.id !== id));
  const [, start] = useTransition();
  if (!shown.length) return null;
  return (
    <div className="mb-6 space-y-2">
      {shown.map((a) => {
        const t = TONE[a.tone];
        const Icon = t.icon;
        return (
          <div key={a.id} role="status" className={clsx("animate-reveal flex items-start gap-3 rounded-2xl border px-4 py-3", t.cls)}>
            <Icon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-label={t.label} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{a.title}</div>
              {a.body && <p className="mt-0.5 text-sm whitespace-pre-line text-ink-2">{a.body}</p>}
            </div>
            {a.dismissible && (
            <button
              type="button"
              aria-label={`关闭公告「${a.title}」`}
              className="zl-press -m-1 flex size-8 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface/70 hover:text-ink"
              onClick={() =>
                start(async () => {
                  hide(a.id);
                  await callAction(() => dismissAnnouncementAction(a.id));
                })
              }
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
