"use client";

import { Check, Mail, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { clearAllLocalData } from "@/lib/drafts";
import { clearOfflineData } from "@/lib/offline/store";
import { callAction } from "@/lib/result";
import {
  cancelEmailChangeAction,
  deleteAccountAction,
  requestEmailChangeAction,
  resendEmailChangeAction,
  updateDisplayNameAction,
} from "@/features/auth/account-actions";

/** Editable display name. */
export function DisplayNameField({ initial }: { initial: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initial ?? "");
  const [pending, start] = useTransition();
  if (!editing) {
    return (
      <span className="flex items-center gap-2">
        {initial ?? "—"}
        <button type="button" onClick={() => setEditing(true)} aria-label="修改名称" className="zl-press rounded-md p-1 text-ink-3 hover:text-ink">
          <Pencil className="size-3.5" aria-hidden="true" />
        </button>
      </span>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await callAction(() => updateDisplayNameAction(name));
          if (!res.ok) return void toast({ tone: "error", title: res.message });
          setEditing(false);
          toast({ tone: "success", title: "名称已更新" });
          router.refresh();
        });
      }}
    >
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} aria-label="名称" className="h-9 text-sm" wrapperClassName="w-56" autoFocus />
      <Button type="submit" size="sm" variant="primary" loading={pending} aria-label="保存名称">
        {!pending && <Check className="size-4" aria-hidden="true" />}
      </Button>
    </form>
  );
}

/**
 * The account's email, with changing it (or, for a GitHub account that only has GitHub's private
 * placeholder, adding a real one). The new address is confirmed from a link sent to it; until
 * then the change waits here and can be sent again or cancelled. Needs the site's mail service.
 */
export function EmailField({
  email,
  placeholder,
  hasPassword,
  mailEnabled,
  pending,
}: {
  email: string;
  placeholder: boolean;
  hasPassword: boolean;
  mailEnabled: boolean;
  pending: { email: string; expiresAt: string } | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const close = () => {
    setOpen(false);
    setForm({ email: "", password: "" });
    setErrors({});
    setError(null);
  };
  const verb = placeholder ? "绑定邮箱" : "更换邮箱";
  return (
    <div className="min-w-0 text-right">
      <div className="flex items-center justify-end gap-2">
        <span className="min-w-0 break-all">{placeholder ? <span className="text-ink-3">未绑定（GitHub 隐私地址）</span> : email}</span>
        {mailEnabled && (
          <Tooltip content={verb} describes={false} touch={false}>
            <button type="button" onClick={() => setOpen(true)} aria-label={verb} className="zl-press shrink-0 rounded-md p-1 text-ink-3 hover:text-ink">
              <Pencil className="size-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        )}
      </div>
      {pending && (
        <div className="mt-2 rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-xs text-ink-2" data-testid="email-change-pending">
          <div className="flex items-start gap-2">
            <Mail className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="min-w-0">
              等待确认：<span className="break-all font-medium text-ink">{pending.email}</span>
              <br />
              打开发到这个邮箱的链接后生效，链接 24 小时内有效。
            </span>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => resendEmailChangeAction());
                  toast(res.ok ? { tone: "success", title: `已重新发送到 ${res.data.email}` } : { tone: "error", title: res.message });
                  router.refresh();
                })
              }
            >
              重新发送
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => cancelEmailChangeAction());
                  toast(res.ok ? { tone: "success", title: "已取消更换邮箱" } : { tone: "error", title: res.message });
                  router.refresh();
                })
              }
            >
              取消更换
            </Button>
          </div>
        </div>
      )}
      <Dialog
        open={open}
        onClose={close}
        dismissible={!busy}
        size="sm"
        title={verb}
        description={
          placeholder
            ? "绑定后可以用这个邮箱登录、找回密码。我们会先发一封确认邮件到新邮箱。"
            : "我们会发一封确认邮件到新邮箱，打开其中的链接后才会更换；原邮箱会收到通知。"
        }
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!form.email || (hasPassword && !form.password)}
              onClick={() =>
                start(async () => {
                  setErrors({});
                  setError(null);
                  const res = await callAction(() => requestEmailChangeAction(form));
                  if (!res.ok) {
                    setErrors(res.fieldErrors ?? {});
                    if (!res.fieldErrors) setError(res.message);
                    return;
                  }
                  close();
                  toast({ tone: "success", title: `确认邮件已发送到 ${res.data.email}` });
                  router.refresh();
                })
              }
            >
              发送确认邮件
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-left">
          {error && <p className="text-sm text-again" role="alert">{error}</p>}
          <Field label="新邮箱" htmlFor="new-email" error={errors.email}>
            <Input id="new-email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          {hasPassword && (
            <Field label="登录密码" htmlFor="email-password" hint="确认是你本人在操作" error={errors.password}>
              <Input id="email-password" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/** Permanently deletes the account after confirming the password (or the email address). */
export function DeleteAccount({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" aria-hidden="true" />
        删除账号
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        dismissible={!pending}
        size="sm"
        title="永久删除账号？"
        description="题目、知识点、复习记录、考试、附件和你创建的共享题库都会被删除，无法恢复。建议先在「备份与导出」下载完整备份。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              取消
            </Button>
            <Button
              variant="destructive"
              loading={pending}
              disabled={!value}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await callAction(() => deleteAccountAction(hasPassword ? { password: value } : { email: value }));
                  if (!res.ok) return void setError(res.message);
                  clearAllLocalData();
                  await clearOfflineData().catch(() => {});
                  window.location.replace(`${window.location.origin}/login?deleted=1`);
                })
              }
            >
              永久删除
            </Button>
          </>
        }
      >
        <Field label={hasPassword ? "输入登录密码确认" : `输入邮箱 ${email} 确认`} htmlFor="delete-confirm" error={error ?? undefined}>
          <Input id="delete-confirm" type={hasPassword ? "password" : "email"} autoComplete={hasPassword ? "current-password" : "off"} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      </Dialog>
    </>
  );
}
