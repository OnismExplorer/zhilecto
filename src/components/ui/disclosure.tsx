"use client";

import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/**
 * Expandable section (replaces <details>): the height animates with a spring through the
 * grid-rows technique, so content of any size opens smoothly.
 */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  open: controlled,
  onOpenChange,
  className,
  summaryClassName,
  variant = "plain",
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  summaryClassName?: string;
  variant?: "plain" | "card";
}) {
  const [inner, setInner] = useState(defaultOpen);
  const open = controlled ?? inner;
  const id = useId();
  const toggle = () => {
    if (controlled === undefined) setInner(!open);
    onOpenChange?.(!open);
  };
  return (
    <div className={clsx(variant === "card" && "rounded-2xl border border-line bg-surface shadow-soft", className)} data-open={open || undefined}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
        className={clsx(
          "zl-press flex w-full items-center gap-2 text-left",
          variant === "card" ? "px-5 py-4 font-medium" : !summaryClassName && "text-sm font-medium text-pine",
          summaryClassName,
        )}
      >
        <ChevronDown
          className={clsx("size-4 shrink-0 transition-transform", open && "rotate-180")}
          style={{ transitionDuration: "var(--spring-bouncy-ms)", transitionTimingFunction: "var(--spring-bouncy)" }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">{summary}</span>
      </button>
      <div
        id={id}
        role="region"
        className="grid transition-[grid-template-rows,opacity]"
        style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0, transitionDuration: "var(--spring-smooth-ms)", transitionTimingFunction: "var(--spring-smooth)" }}
        inert={!open}
        aria-hidden={!open || undefined}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={variant === "card" ? "px-5 pb-5" : "pt-3"}>{children}</div>
        </div>
      </div>
    </div>
  );
}
