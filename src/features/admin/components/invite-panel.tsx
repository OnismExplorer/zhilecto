"use client";

import { IdCard, Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { createInviteAction, revokeInviteAction } from "../actions";
import { OneTimeSecret } from "./one-time-secret";
import { InviteCardDialog } from "./invite-card";
import type { InviteCardData } from "@/features/share/card-canvas";

/**
 * Makes an invite link (shown once) from a note, a number of uses and a lifetime, and while it is
 * shown, an invite card with its QR code to send instead.
 */
export function CreateInvite({ inviter }: { inviter: string | null }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [maxUses, setMaxUses] = useState("1");
  const [days, setDays] = useState("7");
  const [link, setLink] = useState<string | null>(null);
  const [card, setCard] = useState<InviteCardData | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            const res = await callAction(() => createInviteAction({ note, maxUses: Number(maxUses), days: Number(days) }));
            if (!res.ok) return setError(res.message);
            setLink(`${window.location.origin}/register?invite=${res.data.token}`);
            setCard({ inviter, maxUses: Number(maxUses), expiresAt: new Date(Date.now() + Number(days) * 86400_000).toISOString() });
            setNote("");
            router.refresh();
          });
        }}
      >
        <Field label="备注" htmlFor="invite-note">
          <Input id="invite-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} placeholder="只有管理员能看到，例如：前端组" />
        </Field>
        <Field label="可用次数" htmlFor="invite-uses">
          <Input id="invite-uses" type="number" inputMode="numeric" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
        </Field>
        <Field label="有效期" htmlFor="invite-days">
          <Select id="invite-days" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="1">1 天</option>
            <option value="7">7 天</option>
            <option value="30">30 天</option>
            <option value="90">90 天</option>
          </Select>
        </Field>
        <Button type="submit" variant="primary" loading={pending}>
          <Link2 className="size-4" aria-hidden="true" />
          生成链接
        </Button>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {link && (
        <>
          <OneTimeSecret label="邀请链接" value={link} note="链接只显示这一次。拿到链接的人可以直接注册（私人部署也可以），用完次数或过期后自动失效。" />
          {card && (
            <>
              <Button variant="secondary" onClick={() => setCardOpen(true)}>
                <IdCard className="size-4" aria-hidden="true" />
                生成邀请卡片
              </Button>
              <InviteCardDialog open={cardOpen} onClose={() => setCardOpen(false)} data={card} url={link} />
            </>
          )}
        </>
      )}
    </div>
  );
}

export function RevokeInvite({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger-ghost"
      loading={pending}
      onClick={async () => {
        if (!(await confirm({ title: `作废「${label}」？`, description: "已经用它注册的账号不受影响。", confirmText: "作废", tone: "danger" }))) return;
        start(async () => {
          const res = await callAction(() => revokeInviteAction(id));
          if (!res.ok) return void toast({ title: "作废失败", description: res.message, tone: "error" });
          router.refresh();
        });
      }}
    >
      作废
    </Button>
  );
}
