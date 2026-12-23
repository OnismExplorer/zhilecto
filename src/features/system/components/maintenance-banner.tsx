import { Wrench } from "lucide-react";
import Link from "next/link";
import { clsx } from "clsx";
import { withAdmin } from "@/lib/db";
import { currentMaintenance } from "@/lib/maintenance";
import { consoleAccess } from "@/features/admin/actor";

/**
 * 维护模式 at the top of every page while it is on: that nothing can be saved, and what the
 * administrator wrote about it. Console members read that it is on for the others, with the way to end it.
 */
export async function MaintenanceBanner({ userId, className }: { userId: string; className?: string }) {
  const on = await currentMaintenance();
  if (!on) return null;
  const access = await withAdmin((tx) => consoleAccess(tx, userId));
  const off = (cls: string) =>
    access?.permissions.includes("settings.manage") && (
      <Link href="/admin/settings#maintenance" className={clsx("min-h-8 shrink-0 items-center rounded-lg text-sm font-medium text-pine hover:underline", cls)}>
        去关闭
      </Link>
    );
  return (
    <div role="status" data-maintenance className={clsx("flex items-start gap-3 rounded-2xl border border-sun/50 bg-sun-soft px-4 py-3 print:hidden", className)}>
      <Wrench className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{access ? "维护模式已开启：其他用户只能浏览" : "站点维护中：现在只能浏览，不能保存修改"}</p>
        {on.message && <p className="mt-0.5 text-sm whitespace-pre-line wrap-break-word text-ink-2">{on.message}</p>}
        {access && <p className="mt-0.5 text-sm text-ink-3">你是后台成员，自己的修改照常保存。</p>}
        {off("mt-1 -mb-1.5 inline-flex sm:hidden")}
      </div>
      {off("-my-1 hidden px-2 sm:inline-flex")}
    </div>
  );
}
