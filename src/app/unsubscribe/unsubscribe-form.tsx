"use client";

import Link from "next/link";
import { useActionState } from "react";
import { unsubscribeAction, type UnsubscribeState } from "@/features/engagement/unsubscribe-actions";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";

export function UnsubscribeForm({ u, s }: { u: string; s: string }) {
  const [state, action, pending] = useActionState<UnsubscribeState, FormData>(unsubscribeAction, {});
  if (state.done) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success">已退订。之后不会再收到久未学习的提醒邮件；想重新开启，可以在「设置 → 每日提醒」里打开。</Alert>
        <Link href="/today" className={buttonClass("secondary", "lg", "w-full")}>
          回到知拾
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="u" value={u} />
      <input type="hidden" name="s" value={s} />
      <Button type="submit" variant="danger" size="lg" loading={pending} className="w-full">
        {pending ? "正在退订…" : "退订久未学习提醒"}
      </Button>
      <p className="text-center text-meta text-ink-3">只影响这类提醒；每日提醒和账号相关的邮件（如找回密码）照常。</p>
    </form>
  );
}
