"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { changePasswordAction } from "@/features/auth/account-actions";
import { logout } from "@/features/auth/actions";

export function NewPasswordForm() {
  const router = useRouter();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await callAction(() => changePasswordAction({ next, confirm }));
          if (!res.ok) return setError({ message: res.message, fields: res.fieldErrors as Record<string, string> | undefined });
          router.replace("/today");
          router.refresh();
        });
      }}
    >
      {error && !error.fields && <Alert tone="error">{error.message}</Alert>}
      <Field label="新密码" htmlFor="next" required hint="至少 8 位" error={error?.fields?.next}>
        <Input id="next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} maxLength={200} autoFocus />
      </Field>
      <Field label="确认新密码" htmlFor="confirm" required error={error?.fields?.confirm}>
        <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} maxLength={200} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
        保存并进入
      </Button>
      <button type="button" onClick={() => logout()} className="text-sm text-ink-3 hover:text-ink">
        退出登录
      </button>
    </form>
  );
}
