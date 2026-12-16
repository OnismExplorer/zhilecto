import { CircleAlert, CircleCheck } from "lucide-react";
import { describeDevice, LOGIN_METHOD_LABEL, type LoginMethod } from "@/lib/auth/device";
import { formatDateTime } from "@/lib/time";

export type LoginItem = { id: string; method: LoginMethod; success: boolean; ip: string | null; userAgent: string | null; createdAt: Date };

/** Recent sign-ins (and wrong passwords) of an account. */
export function LoginHistory({ items }: { items: LoginItem[] }) {
  if (!items.length) return <p className="py-4 text-sm text-ink-3">还没有登录记录。</p>;
  return (
    <ol className="divide-y divide-line">
      {items.map((e) => (
        <li key={e.id} className="flex items-start gap-3 py-2.5 text-sm">
          {e.success ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-good" aria-label="成功" />
          ) : (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-again" aria-label="失败" />
          )}
          <div className="min-w-0 flex-1">
            <div>
              {e.success ? LOGIN_METHOD_LABEL[e.method] ?? e.method : `${LOGIN_METHOD_LABEL[e.method] ?? e.method} · 密码错误`}
              <span className="ml-2 text-xs text-ink-3">{describeDevice(e.userAgent).label}</span>
            </div>
            <div className="text-xs text-ink-3">
              {formatDateTime(e.createdAt, "Asia/Shanghai")}
              {e.ip && e.ip !== "local" ? ` · ${e.ip}` : ""}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
