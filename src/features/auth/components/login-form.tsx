"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login, type LoginState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useCarriedEmail } from "./auth-stage";

export function LoginForm({ next, expired }: { next?: string; expired?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const carried = useCarriedEmail();
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {expired && !state.error && (
        <Alert tone="warning" title="登录已过期">
          请重新登录。未保存的编辑仍保留在这台设备的本机草稿中。
        </Alert>
      )}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="邮箱" htmlFor="email">
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          defaultValue={state.email ?? carried}
          placeholder="you@example.com"
        />
      </Field>
      <Field
        label="密码"
        htmlFor="password"
        aside={
          <Link href="/password/forgot" className="text-meta text-ink-3 transition-colors hover:text-pine">
            忘记密码？
          </Link>
        }
      >
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} className="mt-2 w-full">
        {pending ? "正在登录…" : "登录"}
      </Button>
    </form>
  );
}
