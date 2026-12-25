"use client";

import { clsx } from "clsx";
import { BriefcaseBusiness, Bot, CheckCheck, ClipboardCheck, Inbox, KeyRound, Trophy, UsersRound, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatAgo } from "@/lib/ago";
import { callAction, type ActionResult } from "@/lib/result";
import { clearReadNotificationsAction, markNotificationsReadAction } from "../actions";

export type NotificationItem = { id: string; kind: string; title: string; body: string; href: string | null; read: boolean; createdAt: string };

const ICON: Record<string, typeof Inbox> = { contribution: Inbox, ai_access: Bot, achievement: Trophy, account: KeyRound, group: UsersRound, challenge: Zap, exam: ClipboardCheck, interview: BriefcaseBusiness };

/** The account's notifications; opening one marks it read, and all can be marked or cleared at once. */
export function NotificationList({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const now = new Date();
  const act = (fn: () => Promise<ActionResult<unknown>>) =>
    start(async () => {
      const res = await callAction(fn);
      if (!res.ok) return void toast({ title: "操作失败", description: res.message, tone: "error" });
      router.refresh();
    });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" disabled={!unread || pending} onClick={() => act(() => markNotificationsReadAction())}>
          <CheckCheck className="size-4" aria-hidden="true" />
          全部标为已读
        </Button>
        <Button size="sm" variant="danger-ghost" disabled={pending || items.every((i) => !i.read)} onClick={() => act(() => clearReadNotificationsAction())}>
          清除已读
        </Button>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {items.map((n) => {
          const Icon = ICON[n.kind] ?? Inbox;
          const body = (
            <>
              <span className={clsx("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", n.read ? "bg-wash-2 text-ink-3" : "bg-pine-soft text-pine")}>
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={clsx("text-sm", n.read ? "text-ink-2" : "font-semibold text-ink")}>{n.title}</span>
                  {!n.read && <span className="size-1.5 shrink-0 rounded-full bg-again" aria-label="未读" />}
                </span>
                {n.body && <span className="mt-0.5 block text-sm text-ink-3">{n.body}</span>}
                <span className="mt-1 block text-xs text-ink-3">{formatAgo(n.createdAt, now)}</span>
              </span>
            </>
          );
          const cls = "flex gap-3 px-4 py-3.5 sm:px-5";
          return (
            <li key={n.id}>
              {n.href ? (
                <Link
                  href={n.href}
                  className={clsx(cls, "transition-colors hover:bg-wash-2/60")}
                  onClick={() => {
                    if (!n.read) void callAction(() => markNotificationsReadAction([n.id]));
                  }}
                >
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
