"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { cancelSecondStep, verifySecondStep, type SecondStepState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function SecondStepForm() {
  const [state, action, pending] = useActionState<SecondStepState, FormData>(verifySecondStep, {});
  const [recovery, setRecovery] = useState(false);
  if (state.expired) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="error">{state.error}</Alert>
        <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
          重新登录
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-5">
        {state.error && <Alert tone="error">{state.error}</Alert>}
        {recovery ? (
          <Field label="恢复码" htmlFor="code" hint="开启两步验证时保存的 10 位恢复码，每个只能用一次">
            <Input key="recovery" id="code" name="code" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="xxxxx-xxxxx" maxLength={20} autoFocus required />
          </Field>
        ) : (
          <Field label="验证码" htmlFor="code">
            <Input
              key="totp"
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\s*\d{3}\s?\d{3}\s*"
              placeholder="6 位数字"
              maxLength={7}
              className="text-center font-mono text-lg tracking-[0.4em] placeholder:font-sans placeholder:text-base placeholder:tracking-normal"
              autoFocus
              required
            />
          </Field>
        )}
        <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
          {pending ? "正在验证…" : "验证并登录"}
        </Button>
      </form>
      <div className="flex items-center justify-between text-meta">
        <button type="button" className="text-pine hover:underline" onClick={() => setRecovery(!recovery)}>
          {recovery ? "改用验证器 App" : "手机不在身边？使用恢复码"}
        </button>
        <form action={cancelSecondStep}>
          <button type="submit" className="text-ink-3 hover:text-ink">
            取消登录
          </button>
        </form>
      </div>
    </div>
  );
}
