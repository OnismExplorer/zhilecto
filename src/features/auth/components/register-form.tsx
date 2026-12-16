"use client";

import { MailCheck } from "lucide-react";
import { useActionState, useState } from "react";
import { register, resendSignup, type RegisterState, type ResendState } from "@/features/auth/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useCarriedEmail } from "./auth-stage";

/**
 * Email sign-up. When the site sends mail (`confirm`), submitting sends a confirmation link
 * instead of signing in; the form then gives way to a note saying where the link went, with
 * a way to send it again or start over with another address.
 */
export function RegisterForm({ next, invite, confirm = false }: { next?: string; invite?: string | null; confirm?: boolean }) {
  const [round, setRound] = useState(0);
  return <SignupForm key={round} next={next} invite={invite} confirm={confirm} onRestart={() => setRound((r) => r + 1)} />;
}

function SignupForm({ next, invite, confirm, onRestart }: { next?: string; invite?: string | null; confirm: boolean; onRestart: () => void }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(register, {});
  const carried = useCarriedEmail();
  const err = (f: RegisterState["field"]) => (state.field === f ? state.error : undefined);
  if (state.sent) return <Sent email={state.sent.email} id={state.sent.id} onRestart={onRestart} />;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error && !state.field && <Alert tone="error">{state.error}</Alert>}
      {next && <input type="hidden" name="next" value={next} />}
      {invite && <input type="hidden" name="invite" value={invite} />}
      <Field label="名称" htmlFor="name" hint="可选，显示在侧栏与分享卡片上" error={err("name")}>
        <Input id="name" name="name" autoComplete="nickname" maxLength={50} defaultValue={state.values?.name} placeholder="例如：小林" />
      </Field>
      <Field label="邮箱" htmlFor="email" required hint={confirm ? "我们会发一封验证邮件到这个地址" : undefined} error={err("email")}>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={200} defaultValue={state.values?.email ?? carried} placeholder="you@example.com" />
      </Field>
      <Field label="密码" htmlFor="password" required hint="至少 8 位" error={err("password")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} />
      </Field>
      <Field label="确认密码" htmlFor="confirm" required error={err("confirm")}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required maxLength={200} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} className="mt-2 w-full">
        {pending ? "正在注册…" : confirm ? "注册并验证邮箱" : "注册并登录"}
      </Button>
    </form>
  );
}

function Sent({ email, id, onRestart }: { email: string; id: string; onRestart: () => void }) {
  const [state, action, pending] = useActionState<ResendState, FormData>(resendSignup, {});
  return (
    <div className="zl-hint-in flex flex-col items-center text-center lg:items-start lg:text-left" role="status">
      <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-pine-soft text-pine">
        <MailCheck className="size-7" aria-hidden="true" />
      </span>
      <p className="text-body font-semibold text-ink">验证邮件已发送</p>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        请打开 <span className="font-medium break-all text-ink">{email}</span> 收到的邮件，点击其中的链接完成注册。链接 24 小时内有效。
      </p>
      <p className="mt-2 text-meta text-ink-3">没收到？看看垃圾邮件箱，或稍等一两分钟。</p>
      {state.error && (
        <Alert tone="error" className="mt-4 w-full text-left">
          {state.error}
        </Alert>
      )}
      {state.resent && !state.error && (
        <p key={state.resent} className="zl-hint-in mt-4 text-sm text-pine">
          已重新发送，之前的链接不再有效。
        </p>
      )}
      <div className="mt-6 flex w-full flex-col gap-3">
        <form action={action}>
          <input type="hidden" name="id" value={id} />
          <Button type="submit" variant="secondary" size="lg" loading={pending} className="w-full">
            重新发送
          </Button>
        </form>
        <button type="button" onClick={onRestart} className="text-sm text-ink-3 transition-colors hover:text-ink">
          换一个邮箱
        </button>
      </div>
    </div>
  );
}
