import { Laptop, MessageCircle, Smartphone, Tablet, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";
import { describeDevice, type DeviceKind } from "@/lib/auth/device";
import { formatAgo } from "@/lib/ago";
import { formatDateTime } from "@/lib/time";

const ICON: Record<DeviceKind, typeof Laptop> = { desktop: Laptop, phone: Smartphone, tablet: Tablet, miniprogram: MessageCircle, unknown: HelpCircle };

export type DeviceItem = { id: string; userAgent: string | null; wechatAppId: string | null; createdAt: Date; lastSeenAt: Date; current: boolean };

/** Signed-in devices, newest activity first; `action` renders a control per device (e.g. 退出). */
export function DeviceList({ devices, action, now = new Date() }: { devices: DeviceItem[]; action?: (d: DeviceItem) => ReactNode; now?: Date }) {
  if (!devices.length) return <p className="py-4 text-sm text-ink-3">没有登录中的设备。</p>;
  return (
    <ul className="divide-y divide-line">
      {devices.map((d) => {
        const { label, kind } = describeDevice(d.userAgent, d.wechatAppId);
        const Icon = ICON[kind];
        return (
          <li key={d.id} className="flex items-center gap-3 py-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-wash-2 text-ink-2">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{label}</span>
                {d.current && <span className="shrink-0 whitespace-nowrap rounded-full bg-pine-soft px-2 text-2xs leading-5 text-pine">当前设备</span>}
              </div>
              <div className="text-xs text-ink-3">
                {d.current ? "正在使用" : `最近活跃 ${formatAgo(d.lastSeenAt, now)}`} · 登录于 {formatDateTime(d.createdAt, "Asia/Shanghai")}
              </div>
            </div>
            {action?.(d)}
          </li>
        );
      })}
    </ul>
  );
}
