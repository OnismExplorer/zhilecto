"use client";

import { useActionState } from "react";
import { confirmSignup } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function ConfirmForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<{ error?: string }, FormData>(confirmSignup, {});
  return (
    <form action={action} className="flex flex-col gap-5">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="token" value={token} />
      <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
        {pending ? "正在创建账号…" : "完成注册并登录"}
      </Button>
      <p className="text-center text-meta text-ink-3">如果这不是你发起的注册，关掉这个页面即可，不会创建账号。</p>
    </form>
  );
}
