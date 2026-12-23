"use client";

import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { mdToPlain } from "@/lib/plain-text";
import { callAction } from "@/lib/result";
import { withdrawContributionAction } from "../actions";

type Item = { id: string; bankName: string; prompt: string; status: "pending" | "approved" | "rejected" | "withdrawn"; note: string; reviewNote: string; points: number; createdAt: string };

const STATUS = {
  pending: { label: "待审核", tone: "bg-hard-soft text-hard" },
  approved: { label: "已收录", tone: "bg-good-soft text-good" },
  rejected: { label: "未收录", tone: "bg-again-soft text-again" },
  withdrawn: { label: "已撤回", tone: "bg-paper-2 text-ink-3" },
} as const;

export function ContributionList({ items }: { items: Item[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <ul className="zl-tiles rounded-2xl border border-line bg-surface @5xl/page:grid-cols-2">
      {items.map((c) => (
        <li key={c.id} className="px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <p className="line-clamp-2 min-w-0 font-medium">{mdToPlain(c.prompt, 300)}</p>
            <span className={clsx("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-medium", STATUS[c.status].tone)}>{STATUS[c.status].label}</span>
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            投稿到「{c.bankName}」 · {new Date(c.createdAt).toLocaleDateString("zh-CN")}
            {c.points > 0 && <span className="ml-1 font-medium text-good">+{c.points} 积分</span>}
          </p>
          {c.reviewNote && <p className="mt-2 rounded-xl bg-paper-2/70 px-3 py-2 text-sm text-ink-2">审核说明：{c.reviewNote}</p>}
          {c.status === "pending" && (
            <Button
              size="sm"
              variant="danger-ghost"
              className="mt-2 -ml-2"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => withdrawContributionAction(c.id));
                  if (!res.ok) return void toast({ tone: "error", title: res.message });
                  router.refresh();
                })
              }
            >
              撤回
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
