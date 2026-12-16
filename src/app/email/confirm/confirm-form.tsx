"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmEmailChangeAction, type EmailConfirmState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";

export function ConfirmEmailForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<EmailConfirmState, FormData>(confirmEmailChangeAction, {});
  if (state.changed) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success">
          邮箱已更换为 <span className="break-all">{state.changed}</span>。之后请用新邮箱登录。
        </Alert>
        <Link href="/manage/settings/account" className={buttonClass("primary", "lg", "w-full")}>
          前往账号与安全
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="token" value={token} />
      <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
        {pending ? "正在更换…" : "确认更换邮箱"}
      </Button>
      <p className="text-center text-meta text-ink-3">如果这不是你发起的更换，关掉这个页面即可，账号的邮箱不会改变。</p>
    </form>
  );
}
