"use client";

import { UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { createUserAction } from "../actions";
import { OneTimeSecret } from "./one-time-secret";

/**
 * 新建账号: email and name; the account gets a one-time password to hand over. Super
 * administrators may make it a super administrator at once.
 */
export function CreateUser({ canMakeSuper = false }: { canMakeSuper?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  const [done, setDone] = useState<{ email: string; password: string; userId: string } | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setTimeout(() => {
      setDone(null);
      setEmail("");
      setName("");
      setAdmin(false);
      setError(null);
    }, 250);
  };
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <UserPlus className="size-4" aria-hidden="true" />
        新建账号
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title={done ? "账号已创建" : "新建账号"}
        description={done ? undefined : "系统生成一个临时密码；对方首次登录后需要设置自己的密码。"}
        footer={
          done ? (
            <>
              <Button onClick={() => router.push(`/admin/users/${done.userId}`)}>查看账号</Button>
              <Button variant="primary" onClick={close}>
                完成
              </Button>
            </>
          ) : (
            <>
              <Button onClick={close}>取消</Button>
              <Button
                variant="primary"
                loading={pending}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const res = await callAction(() => createUserAction({ email, name, admin }));
                    if (!res.ok) return setError({ message: res.message, fields: res.fieldErrors as Record<string, string> | undefined });
                    setDone({ email, ...res.data });
                    router.refresh();
                  })
                }
              >
                创建
              </Button>
            </>
          )
        }
      >
        {done ? (
          <OneTimeSecret label={`${done.email} 的临时密码`} value={done.password} note="临时密码只显示这一次，请现在复制并通过可靠的方式交给对方。" />
        ) : (
          <div className="space-y-4">
            {error && !error.fields && <Alert tone="error">{error.message}</Alert>}
            <Field label="邮箱" htmlFor="new-user-email" required error={error?.fields?.email}>
              <Input id="new-user-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="off" />
            </Field>
            <Field label="名称" htmlFor="new-user-name" hint="可选" error={error?.fields?.name}>
              <Input id="new-user-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
            </Field>
            {canMakeSuper && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} className="size-4 accent-[var(--pine)]" />
                同时设为超级管理员
              </label>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
