"use client";

import clsx from "clsx";
import { Check, Hand, Moon, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Meter } from "@/components/content/rating-bar";
import { callAction } from "@/lib/result";
import type { GroupBoard as Board, GroupMember } from "../service";
import { nudgeAction } from "../actions";

/** 一起连续 and this week's 合作目标: what the group does together. */
export function TogetherCard({ board: b, compact = false }: { board: Pick<Board, "together" | "goal" | "weeklyTarget">; compact?: boolean }) {
  const t = b.together;
  const short = Math.max(0, t.neededToday - t.studiedToday);
  return (
    <div className={clsx("grid gap-5", !compact && "sm:grid-cols-2")}>
      <div>
        <p className="text-meta text-ink-3">一起连续</p>
        <p className="mt-1 flex items-baseline gap-1.5">
          <span className="font-display tabular text-4xl font-medium" data-testid="together-streak">
            {t.streak}
          </span>
          <span className="text-sm text-ink-3">天</span>
        </p>
        <p className="mt-2 text-sm text-ink-2">
          {t.present < 2
            ? "邀请至少 1 位队友，就能开始一起连续。"
            : short === 0
              ? `今天 ${t.studiedToday} / ${t.present} 人已学，今天算一起学了。`
              : `今天 ${t.studiedToday} / ${t.present} 人已学，再有 ${short} 人学习就算一起学了。`}
        </p>
      </div>
      <div>
        <p className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-meta text-ink-3">本周合作目标</span>
          <span className="tabular text-sm" data-testid="group-goal">
            <b className="font-semibold">{b.goal.done}</b> / {b.goal.target} 次
          </span>
        </p>
        <Meter value={b.goal.done} max={b.goal.target} label="本周合作目标进度" />
        <p className="mt-2 text-xs text-ink-3">
          {b.goal.done >= b.goal.target ? "本周目标完成了，大家都很棒。" : `在学 ${b.goal.active} 人 × 每人 ${b.weeklyTarget} 次；休息中的成员不计入目标。`}
        </p>
      </div>
    </div>
  );
}

function NudgeButton({ groupId, member }: { groupId: string; member: GroupMember }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (member.nudgedToday || msg?.ok) return <span className="text-xs text-ink-3">{msg?.text ?? "今天拍过了"}</span>;
  if (!member.canNudge) return null;
  return (
    <span className="flex flex-col items-end">
      <Button
        size="sm"
        variant="secondary"
        loading={pending}
        aria-label={`拍一拍 ${member.name}`}
        onClick={() =>
          start(async () => {
            const res = await callAction(() => nudgeAction(groupId, member.userId));
            setMsg(res.ok ? { ok: true, text: "已拍了拍 TA" } : { ok: false, text: res.message });
            if (res.ok) router.refresh();
          })
        }
      >
        <Hand className="size-3.5" aria-hidden="true" />
        拍一拍
      </Button>
      {msg && !msg.ok && <span className="mt-1 text-xs text-again">{msg.text}</span>}
    </span>
  );
}

export function MemberList({ board: b }: { board: Board }) {
  return (
    <ul className="divide-y divide-line" aria-label="成员">
      {b.members.map((m) => (
        <li key={m.userId} className="flex items-center gap-3 py-3" data-testid="group-member">
          <span
            aria-hidden="true"
            className={clsx("flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold", m.studiedToday ? "bg-pine-soft text-pine" : "bg-wash-2 text-ink-3")}
          >
            {m.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm">
              <span className="truncate font-medium">{m.name}</span>
              {m.isMe && <span className="text-ink-3">（我）</span>}
              {m.isOwner && <Badge tone="outline">组长</Badge>}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-3 tabular">
              {m.studiedToday ? (
                <span className="flex items-center gap-1 text-good">
                  <Check className="size-3.5" aria-hidden="true" />
                  今天学了 {m.today} 次
                </span>
              ) : m.resting ? (
                <span className="flex items-center gap-1">
                  <Moon className="size-3.5" aria-hidden="true" />
                  休息中
                </span>
              ) : (
                <span>今天还没学</span>
              )}
              <span>连续 {m.streak} 天</span>
              <span>本周 {m.week} 次</span>
            </p>
          </div>
          <NudgeButton groupId={b.id} member={m} />
        </li>
      ))}
    </ul>
  );
}

export function GroupBoardView({ board }: { board: Board }) {
  return (
    <div className="space-y-6">
      <section aria-label="一起学习" className="rounded-card border border-pine/25 bg-[color-mix(in_oklab,var(--pine)_6%,var(--surface))] p-5 sm:p-6">
        <TogetherCard board={board} />
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <UsersRound className="size-4 text-pine" aria-hidden="true" />
          成员（{board.members.length}）
        </h2>
        <MemberList board={board} />
        <p className="mt-2 text-xs leading-relaxed text-ink-3">
          组内只显示学没学、学了几次和连续天数，不显示具体题目和对错，也没有组内排名。拍一拍每天只能拍同一个人一次，对方可以关闭。
        </p>
      </section>
    </div>
  );
}
