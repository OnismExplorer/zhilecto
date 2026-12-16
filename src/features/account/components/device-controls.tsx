"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { revokeDeviceAction, revokeOtherDevicesAction } from "../actions";

export function SignOutDevice({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger-ghost"
      loading={pending}
      aria-label={`退出 ${label}`}
      onClick={() =>
        start(async () => {
          const res = await callAction(() => revokeDeviceAction(id));
          if (!res.ok) return void toast({ title: "退出失败", description: res.message, tone: "error" });
          toast({ title: `已退出 ${label}`, tone: "success" });
          router.refresh();
        })
      }
    >
      退出
    </Button>
  );
}

export function SignOutOthers({ count }: { count: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  if (!count) return null;
  return (
    <Button
      size="sm"
      variant="danger"
      loading={pending}
      onClick={async () => {
        if (!(await confirm({ title: `退出其他 ${count} 台设备？`, description: "这些设备需要重新登录；这台设备不受影响。", confirmText: "全部退出", tone: "danger" }))) return;
        start(async () => {
          const res = await callAction(() => revokeOtherDevicesAction());
          if (!res.ok) return void toast({ title: "退出失败", description: res.message, tone: "error" });
          toast({ title: `已退出 ${res.data.signedOut} 台设备`, tone: "success" });
          router.refresh();
        });
      }}
    >
      退出其他设备
    </Button>
  );
}
