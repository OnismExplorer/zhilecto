"use client";

import { useActionState, useState } from "react";
import { resetPassword, type ResetState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function ResetForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPassword, {});
  const err = (f: ResetState["field"]) => (state.field === f ? state.error : undefined);
  // Controlled: a form action resets its fields, and a mismatch should not wipe what was typed.
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error && !state.field && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers save the new password for the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="新密码" htmlFor="password" required hint="至少 8 位" error={err("password")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="确认新密码" htmlFor="confirm" required error={err("confirm")}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required maxLength={200} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} className="mt-2 w-full">
        {pending ? "正在保存…" : "保存并登录"}
      </Button>
    </form>
  );
}
