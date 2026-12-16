"use client";

import { LogOut } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm";
import { useFormStatus } from "react-dom";
import { logout } from "@/features/auth/actions";
import { clearAllLocalData } from "@/lib/drafts";
import { clearOfflineData, lastUser, listQueue, syncQueue } from "@/lib/offline/store";
import { clsx } from "clsx";

function Submit({ className, label }: { className?: string; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      <LogOut className="size-4" aria-hidden="true" />
      {pending ? "正在退出…" : label}
    </button>
  );
}

/**
 * Signs out and removes this device's private drafts, offline packs and caches. Pending offline
 * ratings are synced first; if some cannot be, the user is asked before they are discarded.
 */
async function prepareLogout(form: HTMLFormElement, confirm: ReturnType<typeof useConfirm>) {
  const user = lastUser();
  try {
    if (user) {
      await Promise.race([syncQueue(user.id), new Promise((r) => setTimeout(r, 5000))]);
      const left = (await listQueue(user.id)).filter((q) => q.status === "pending").length;
      if (left && !(await confirm({ title: "还有离线自评没有同步", description: `${left} 条离线自评尚未上传，退出后会丢失。`, confirmText: "仍要退出", tone: "danger" }))) return;
    }
    await clearOfflineData();
  } catch {
    /* storage unavailable: nothing to clear */
  }
  clearAllLocalData();
  form.dataset.ready = "1";
  form.requestSubmit();
}

export function LogoutButton({ className, label = "退出登录" }: { className?: string; label?: string }) {
  const confirm = useConfirm();
  return (
    <form
      action={logout}
      onSubmit={(e) => {
        const form = e.currentTarget;
        if (form.dataset.ready === "1") return;
        e.preventDefault();
        void prepareLogout(form, confirm);
      }}
    >
      <Submit
        label={label}
        className={clsx(
          "inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-ink-3 transition-colors hover:bg-wash-2 hover:text-ink",
          className,
        )}
      />
    </form>
  );
}
