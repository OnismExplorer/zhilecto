"use client";

import { Copy, Link2, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { QrCode } from "@/components/ui/qr-code";
import { callAction } from "@/lib/result";
import type { GroupBoard } from "../service";
import { MAX_MEMBERS } from "../together";
import { deleteGroupAction, leaveGroupAction, removeGroupMemberAction, setGroupInviteAction, setGroupNudgesMutedAction } from "../actions";
import { GroupForm } from "./group-form";

type Result = { ok: true; data?: unknown } | { ok: false; message: string };

/** Invite link and QR code, my settings, and (for the owner) the group's. */
export function GroupPanel({ board: b, origin }: { board: GroupBoard; origin: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const run = (fn: () => Promise<Result>, then?: () => void) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) return setError(res.message);
      if (then) then();
      else router.refresh();
    });
  const url = b.inviteToken ? `${origin}/groups/join/${b.inviteToken}` : null;
  const room = MAX_MEMBERS - b.members.length;

  return (
    <aside className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Link2 className="size-4 text-pine" aria-hidden="true" />
          邀请队友
        </h2>
        {room <= 0 ? (
          <p className="text-sm text-ink-3">小组已满 {MAX_MEMBERS} 人。</p>
        ) : url ? (
          <>
            <p className="text-xs text-ink-3">把链接或二维码发给朋友，登录后打开即可加入（还能加入 {room} 人）。</p>
            <div className="flex justify-center rounded-xl bg-white p-3">
              <QrCode value={url} label={`加入「${b.name}」的二维码`} className="size-40" />
            </div>
            <div className="flex gap-2">
              <input readOnly value={url} aria-label="邀请链接" className="zl-field min-w-0 flex-1 rounded-lg px-2 py-1.5 font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button
                size="sm"
                variant="secondary"
                aria-label="复制邀请链接"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  } catch {
                    /* clipboard unavailable: the field can be copied by hand */
                  }
                }}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                {copied ? "已复制" : ""}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-ink-3">{b.isOwner ? "邀请链接已关闭。" : "组长关闭了邀请链接。"}</p>
        )}
        {b.isOwner && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => callAction(() => setGroupInviteAction(b.id, true)))}>
              {url ? "换一个链接" : "开启邀请"}
            </Button>
            {url && (
              <Button size="sm" variant="danger-ghost" loading={pending} onClick={() => run(() => callAction(() => setGroupInviteAction(b.id, false)))}>
                关闭邀请
              </Button>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Settings className="size-4 text-pine" aria-hidden="true" />
          设置
        </h2>
        <Switch
          checked={!b.nudgesMuted}
          disabled={pending}
          onChange={(on) => run(() => callAction(() => setGroupNudgesMutedAction(b.id, !on)))}
          label="接收这个小组的拍一拍"
          description="队友每天最多拍你一次；白天会推送到开启了通知的设备。"
        />
        {b.isOwner && (
          <>
            <GroupForm group={{ id: b.id, name: b.name, weeklyTarget: b.weeklyTarget }} />
            {b.members.length > 1 && (
              <div>
                <p className="mb-2 text-sm font-medium">移除成员</p>
                <ul className="space-y-1.5">
                  {b.members
                    .filter((m) => !m.isMe)
                    .map((m) => (
                      <li key={m.userId} className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate">{m.name}</span>
                        <Button
                          size="sm"
                          variant="danger-ghost"
                          loading={pending}
                          onClick={async () => {
                            if (await confirm({ title: `把 ${m.name} 移出小组？`, description: "TA 的学习记录不受影响，之后可以用邀请链接重新加入。", confirmText: "移除", tone: "danger" }))
                              run(() => callAction(() => removeGroupMemberAction(b.id, m.userId)));
                          }}
                        >
                          移除
                        </Button>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button
            size="sm"
            variant="danger-ghost"
            loading={pending}
            onClick={async () => {
              const description = b.members.length === 1 ? "你是最后一位成员，退出后小组会被解散。" : b.isOwner ? "最早加入的成员会成为新组长。" : "之后可以用邀请链接重新加入。";
              if (await confirm({ title: "退出这个小组？", description, confirmText: "退出", tone: "danger" }))
                run(() => callAction(() => leaveGroupAction(b.id)), () => router.push("/groups"));
            }}
          >
            退出小组
          </Button>
          {b.isOwner && b.members.length > 1 && (
            <Button
              size="sm"
              variant="danger"
              loading={pending}
              onClick={async () => {
                if (await confirm({ title: "解散这个小组？", description: "所有成员都会离开，一起连续的天数不再保留。每个人自己的学习记录不受影响。", confirmText: "解散", tone: "danger" }))
                  run(() => callAction(() => deleteGroupAction(b.id)), () => router.push("/groups"));
              }}
            >
              解散小组
            </Button>
          )}
        </div>
      </section>
    </aside>
  );
}
