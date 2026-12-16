"use client";

import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { changePasswordAction, unlinkGithubAction } from "@/features/auth/account-actions";

type Props = {
  hasPassword: boolean;
  githubEnabled: boolean;
  github: { login: string | null; email: string | null } | null;
  notice: { tone: "success" | "error"; message: string } | null;
};

export function AccountPanel({ hasPassword, githubEnabled, github, notice }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState(notice);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });

  return (
    <div className="space-y-6">
      {msg && <Alert tone={msg.tone}>{msg.message}</Alert>}
      {(githubEnabled || github) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">GitHub</div>
            <div className="text-sm text-ink-3">
              {github ? `已绑定 @${github.login ?? "未知"}${github.email ? ` · ${github.email}` : ""}` : "未绑定。绑定后可以用 GitHub 一键登录。"}
            </div>
          </div>
          {github ? (
            <Button
              variant="danger"
              loading={pending}
              disabled={!hasPassword}
              title={hasPassword ? undefined : "请先设置登录密码"}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => unlinkGithubAction());
                  setMsg(res.ok ? { tone: "success", message: "已解绑 GitHub。" } : { tone: "error", message: res.message });
                  if (res.ok) router.refresh();
                })
              }
            >
              解绑
            </Button>
          ) : (
            githubEnabled && (
              // A full navigation: the OAuth flow leaves the app.
              <a href="/api/auth/github?intent=link" className={buttonClass("secondary")}>
                绑定 GitHub
              </a>
            )
          )}
        </div>
      )}
      <form
        // A divider only when the GitHub row sits above the password form.
        className={clsx("space-y-4", (githubEnabled || github) && "border-t border-line pt-5")}
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          start(async () => {
            const res = await callAction(() => changePasswordAction(form));
            if (res.ok) {
              setForm({ current: "", next: "", confirm: "" });
              setMsg({ tone: "success", message: hasPassword ? "密码已修改，其他设备已退出登录。" : "密码已设置，现在也可以用邮箱和密码登录。" });
              router.refresh();
            } else {
              setErrors(res.fieldErrors ?? {});
              setMsg({ tone: "error", message: res.message });
            }
          });
        }}
      >
        <div>
          <div className="text-sm font-medium">{hasPassword ? "修改密码" : "设置登录密码"}</div>
          {!hasPassword && <p className="mt-1 text-sm text-ink-3">这个账号通过 GitHub 创建，还没有密码。设置后也可以用邮箱登录。</p>}
        </div>
        {hasPassword && (
          <Field label="当前密码" htmlFor="pw-current" error={errors.current}>
            <Input id="pw-current" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="新密码" htmlFor="pw-next" hint="至少 8 位" error={errors.next}>
            <Input id="pw-next" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
          </Field>
          <Field label="确认新密码" htmlFor="pw-confirm" error={errors.confirm}>
            <Input id="pw-confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
          </Field>
        </div>
        <Button type="submit" variant="primary" loading={pending}>
          {hasPassword ? "修改密码" : "设置密码"}
        </Button>
      </form>
    </div>
  );
}
