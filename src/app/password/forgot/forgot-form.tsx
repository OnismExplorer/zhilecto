"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { forgotPassword, type ForgotState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function ForgotForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotPassword, {});
  if (state.sent) {
    return (
      <div className="zl-hint-in flex flex-col items-center text-center" role="status">
        <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-pine-soft text-pine">
          <MailCheck className="size-7" aria-hidden="true" />
        </span>
        <p className="text-sm leading-relaxed text-ink-2">
          如果 <span className="font-medium break-all text-ink">{state.sent}</span> 注册过知拾，重置链接已经发到这个邮箱，30 分钟内有效。
        </p>
        <p className="mt-2 text-meta text-ink-3">没收到？看看垃圾邮件箱，或确认邮箱是否填写正确。</p>
        <Link href="/login" className="mt-8 text-sm font-medium text-pine hover:underline">
          返回登录
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Field label="邮箱" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={200} placeholder="you@example.com" autoFocus />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} className="mt-2 w-full">
        {pending ? "正在发送…" : "发送重置链接"}
      </Button>
      <Link href="/login" className="text-center text-sm text-ink-3 transition-colors hover:text-ink">
        想起来了，返回登录
      </Link>
    </form>
  );
}
