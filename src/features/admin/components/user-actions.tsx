"use client";

import { Ban, KeyRound, LogOut, ShieldOff, Trash2, UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction, type ActionResult } from "@/lib/result";
import { deleteUserAction, resetUserPasswordAction, resetUserTotpAction, setUserDisabledAction, signOutUserAction } from "../actions";
import { OneTimeSecret } from "./one-time-secret";

type Target = { id: string; email: string; disabled: boolean; totp: boolean; sessions: number };

/**
 * What an administrator can do to an account (not their own: the server refuses that too), as far
 * as their permissions go. Roles are given in their own section.
 */
export function UserActions({ user, self, can }: { user: Target; self: boolean; can: { manage: boolean; delete: boolean } }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const run = (fn: () => Promise<ActionResult<unknown>>, success: string) =>
    start(async () => {
      const res = await callAction(fn);
      if (!res.ok) return void toast({ title: "操作失败", description: res.message, tone: "error" });
      toast({ title: success, tone: "success" });
      router.refresh();
    });

  if (self) {
    return <Alert tone="info">这是你自己的账号。修改自己的密码、登录设备或删除账号，请到「账号与安全」。</Alert>;
  }

  const all: { key: string; icon: ReactNode; label: string; desc: string; danger?: boolean; onClick: () => void }[] = [
    user.disabled
      ? {
          key: "enable",
          icon: <UserCheck className="size-4" />,
          label: "启用账号",
          desc: "恢复登录，之前的数据都在。",
          onClick: () => run(() => setUserDisabledAction(user.id, false), "已启用账号"),
        }
      : {
          key: "disable",
          icon: <Ban className="size-4" />,
          label: "禁用账号",
          desc: "立即退出所有设备，之后无法登录；数据保留，可随时启用。",
          danger: true,
          onClick: async () => {
            if (await confirm({ title: `禁用 ${user.email}？`, description: "对方会立即退出所有设备，并且无法再登录，直到你重新启用。", confirmText: "禁用", tone: "danger" })) {
              run(() => setUserDisabledAction(user.id, true), "已禁用账号");
            }
          },
        },
    {
      key: "signout",
      icon: <LogOut className="size-4" />,
      label: "强制下线",
      danger: true,
      desc: user.sessions ? `退出当前登录的 ${user.sessions} 台设备。` : "当前没有登录的设备。",
      onClick: () => run(() => signOutUserAction(user.id), "已强制下线"),
    },
    {
      key: "reset",
      icon: <KeyRound className="size-4" />,
      label: "重置密码",
      danger: true,
      desc: "生成临时密码并退出所有设备；对方登录后需设置新密码。",
      onClick: async () => {
        if (!(await confirm({ title: `重置 ${user.email} 的密码？`, description: "原密码立即失效，对方的所有设备都会退出。", confirmText: "重置", tone: "danger" }))) return;
        start(async () => {
          const res = await callAction(() => resetUserPasswordAction(user.id));
          if (!res.ok) return void toast({ title: "重置失败", description: res.message, tone: "error" });
          setPassword(res.data.password);
          router.refresh();
        });
      },
    },
    ...(user.totp
      ? [
          {
            key: "totp",
            icon: <ShieldOff className="size-4" />,
            label: "关闭两步验证",
            danger: true,
            desc: "对方丢失验证器又没有恢复码时使用；之后只凭密码即可登录。",
            onClick: async () => {
              const ok = await confirm({
                title: `关闭 ${user.email} 的两步验证？`,
                description: "请先确认对方的身份。关闭后对方只凭密码就能登录，可以在「账号与安全」中重新开启。",
                confirmText: "关闭两步验证",
                tone: "danger",
              });
              if (ok) run(() => resetUserTotpAction(user.id), "已关闭两步验证");
            },
          },
        ]
      : []),
    { key: "delete", icon: <Trash2 className="size-4" />, label: "删除账号", desc: "永久删除账号与其全部内容，无法恢复。", danger: true, onClick: () => setDeleting(true) },
  ];
  const items = all.filter((it) => (it.key === "delete" ? can.delete : can.manage));

  return (
    <>
      <ul className="divide-y divide-line">
        {items.map((it) => (
          <li key={it.key} className="flex items-center gap-3 py-3">
            <span className={it.danger ? "text-again" : "text-ink-2"} aria-hidden="true">
              {it.icon}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-sm font-medium ${it.danger ? "text-again" : ""}`}>{it.label}</div>
              <div className="text-xs text-ink-3">{it.desc}</div>
            </div>
            <Button size="sm" variant={it.danger ? "danger" : "secondary"} disabled={pending || (it.key === "signout" && !user.sessions)} onClick={it.onClick}>
              {it.label}
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={password !== null}
        onClose={() => setPassword(null)}
        title="密码已重置"
        footer={
          <Button variant="primary" onClick={() => setPassword(null)}>
            完成
          </Button>
        }
      >
        {password && <OneTimeSecret label={`${user.email} 的临时密码`} value={password} note="临时密码只显示这一次。对方用它登录后，需要立即设置自己的密码。" />}
      </Dialog>
      <DeleteUser user={user} open={deleting} onClose={() => setDeleting(false)} />
    </>
  );
}

function DeleteUser({ user, open, onClose }: { user: Target; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="删除账号"
      description="账号与其全部题目、知识点、记录、附件和创建的题库都会被永久删除，无法恢复。"
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="destructive"
            loading={pending}
            disabled={email.trim().toLowerCase() !== user.email.toLowerCase()}
            onClick={() =>
              start(async () => {
                const res = await callAction(() => deleteUserAction(user.id, email));
                if (!res.ok) return setError(res.message);
                toast({ title: "账号已删除", tone: "success" });
                router.replace("/admin/users");
              })
            }
          >
            永久删除
          </Button>
        </>
      }
    >
      <Field label={`输入 ${user.email} 以确认`} htmlFor="confirm-email" error={error ?? undefined}>
        <Input id="confirm-email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      </Field>
    </Dialog>
  );
}
