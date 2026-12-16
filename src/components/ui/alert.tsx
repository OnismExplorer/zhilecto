import { clsx } from "clsx";
import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

export function Alert({ tone = "info", title, children, actions, className }: { tone?: "info" | "error" | "success" | "warning"; title?: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }) {
  const Icon = tone === "error" || tone === "warning" ? AlertCircle : tone === "success" ? CheckCircle2 : Info;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={clsx(
        "flex gap-3 rounded-xl border px-4 py-3 text-sm",
        tone === "info" && "border-line bg-surface-2 text-ink-2",
        tone === "error" && "border-again/20 bg-again-soft/70 text-again",
        tone === "warning" && "border-hard/20 bg-hard-soft/70 text-hard",
        tone === "success" && "border-pine/15 bg-pine-soft/70 text-pine",
        className,
      )}
    >
      {/* The icon sits in a small coin of its colour, so the tone never rests on colour alone. */}
      <span
        className={clsx(
          "mt-px flex size-6 shrink-0 items-center justify-center rounded-full",
          tone === "info" ? "bg-wash-2 text-ink-2" : "bg-current/10",
        )}
        aria-hidden="true"
      >
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className={clsx(title && "mt-0.5", "text-meta leading-relaxed opacity-90")}>{children}</div>}
        {actions && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
