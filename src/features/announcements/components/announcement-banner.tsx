"use client";

import { clsx } from "clsx";
import { Info, Megaphone, PartyPopper, Undo2, X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { callAction } from "@/lib/result";
import { dismissAnnouncementAction, restoreAnnouncementAction } from "../actions";

export type BannerAnnouncement = { id: string; title: string; body: string; tone: "info" | "success" | "warning"; dismissible: boolean };

const TONE = {
  info: { icon: Info, cls: "border-sky/40 bg-[color-mix(in_oklab,var(--sky)_12%,var(--surface))]", label: "通知" },
  success: { icon: PartyPopper, cls: "border-pine/25 bg-pine-soft", label: "好消息" },
  warning: { icon: Megaphone, cls: "border-sun/50 bg-sun-soft", label: "提醒" },
};

/** How long closing one can be undone from the page. */
const UNDO_MS = 8000;

/** One announcement as it looks at the top of 今日 (also the editor's preview, without `onClose`). */
export function AnnouncementCard({ a, onClose, preview }: { a: Pick<BannerAnnouncement, "title" | "body" | "tone" | "dismissible">; onClose?: () => void; preview?: boolean }) {
  const t = TONE[a.tone];
  const Icon = t.icon;
  return (
    <div role={preview ? undefined : "status"} className={clsx("flex items-start gap-3 rounded-2xl border px-4 py-3", !preview && "animate-reveal", t.cls)}>
      <Icon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-label={t.label} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium wrap-break-word">{a.title || "（标题）"}</div>
        {a.body && <p className="mt-0.5 text-sm whitespace-pre-line wrap-break-word text-ink-2">{a.body}</p>}
      </div>
      {a.dismissible && (
        <button
          type="button"
          aria-label={`关闭公告「${a.title}」`}
          disabled={!onClose}
          className="zl-press -m-1 flex size-8 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface/70 hover:text-ink disabled:pointer-events-none"
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * Site announcements at the top of 今日; closing one hides it on every device of this account,
 * and can be undone for a few seconds. Those an administrator made impossible to close have no
 * close button and stay until they end.
 */
export function AnnouncementBanners({ items }: { items: BannerAnnouncement[] }) {
  // Kept here, not copied from `items`: the page refreshes (focus, live updates) while a close or
  // an undo is still being saved, and must not bring back or drop what was just done.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [back, setBack] = useState<BannerAnnouncement[]>([]);
  const [closed, setClosed] = useState<BannerAnnouncement | null>(null);
  const [, start] = useTransition();
  useEffect(() => {
    if (!closed) return;
    const t = setTimeout(() => setClosed(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [closed]);
  const list = [...back.filter((b) => !items.some((i) => i.id === b.id)), ...items].filter((a) => !gone.has(a.id));

  const close = (a: BannerAnnouncement) => {
    setGone((g) => new Set(g).add(a.id));
    setClosed(a);
    start(async () => {
      await callAction(() => dismissAnnouncementAction(a.id));
    });
  };
  const undo = () => {
    if (!closed) return;
    const a = closed;
    setClosed(null);
    setGone((g) => {
      const next = new Set(g);
      next.delete(a.id);
      return next;
    });
    setBack((l) => [a, ...l.filter((x) => x.id !== a.id)]);
    start(async () => {
      await callAction(() => restoreAnnouncementAction(a.id));
    });
  };

  if (!list.length && !closed) return null;
  return (
    <div className="mb-6 space-y-2">
      {list.map((a) => (
        <AnnouncementCard key={a.id} a={a} onClose={() => close(a)} />
      ))}
      {closed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2 text-sm text-ink-2">
          <span className="min-w-0">已关闭「{closed.title}」，你的其他设备上也不再显示。</span>
          <button type="button" onClick={undo} className="zl-press inline-flex h-8 items-center gap-1 rounded-lg px-2 font-medium text-pine hover:bg-pine-soft">
            <Undo2 className="size-4" aria-hidden="true" />
            撤销
          </button>
        </div>
      )}
    </div>
  );
}
