"use client";

import { clsx } from "clsx";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { animateSpring } from "@/lib/motion/spring";
import { Portal } from "./overlay";

export type ToastOptions = {
  title: ReactNode;
  description?: ReactNode;
  tone?: "success" | "error" | "info";
  /** e.g. { label: "撤销", onClick } */
  action?: { label: string; onClick: () => void };
  /** ms; 0 keeps it until dismissed. */
  duration?: number;
  /** A toast with the same key replaces the one showing (e.g. one rating after another). */
  key?: string;
};
type Item = Omit<ToastOptions, "key"> & { slot?: string; id: number; leaving?: boolean };

const Ctx = createContext<((t: ToastOptions) => number) | null>(null);
const ICON = { success: CheckCircle2, error: XCircle, info: Info };
const COLOR = { success: "text-good", error: "text-again", info: "text-pine" };

/**
 * Toasts stack at the bottom (above the phone navigation), spring in, pause on hover and can be
 * swiped away sideways. Actions such as "撤销" are part of the toast.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const seq = useRef(0);
  const remove = useCallback((id: number) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 200);
  }, []);
  const push = useCallback(({ key: slot, ...t }: ToastOptions) => {
    const id = ++seq.current;
    setItems((list) => [...list.filter((x) => !slot || x.slot !== slot).slice(-3), { ...t, slot, id }]);
    return id;
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <Portal>
        <ol
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 lg:right-6 lg:bottom-6 lg:left-auto lg:items-end"
        >
          {items.map((t) => (
            <ToastView key={t.id} item={t} onDone={() => remove(t.id)} />
          ))}
        </ol>
      </Portal>
    </Ctx.Provider>
  );
}

function ToastView({ item, onDone }: { item: Item; onDone: () => void }) {
  const ref = useRef<HTMLLIElement>(null);
  const [paused, setPaused] = useState(false);
  const drag = useRef<{ x: number; dx: number } | null>(null);
  const tone = item.tone ?? "info";
  const Icon = ICON[tone];
  const duration = item.duration ?? (item.action ? 6000 : 3800);

  useEffect(() => {
    void animateSpring(ref.current, [{ transform: "translateY(24px) scale(0.96)", opacity: 0 }, { transform: "none", opacity: 1 }], { spring: "bouncy", fill: "none" });
  }, []);
  useEffect(() => {
    if (!duration || paused || item.leaving) return;
    const t = setTimeout(onDone, duration);
    return () => clearTimeout(t);
  }, [duration, paused, item.leaving, onDone]);

  return (
    <li
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onPointerDown={(e) => {
        // Capturing the pointer would take the click away from 撤销 and the close button.
        if ((e.target as HTMLElement).closest("button")) return;
        drag.current = { x: e.clientX, dx: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current || !ref.current) return;
        drag.current.dx = e.clientX - drag.current.x;
        ref.current.style.transform = `translateX(${drag.current.dx}px)`;
        ref.current.style.opacity = String(1 - Math.min(1, Math.abs(drag.current.dx) / 240));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d || !ref.current) return;
        if (Math.abs(d.dx) > 90) return onDone();
        ref.current.style.transform = "";
        ref.current.style.opacity = "";
        void animateSpring(ref.current, [{ transform: `translateX(${d.dx}px)` }, { transform: "none" }], { spring: "snappy", fill: "none" });
      }}
      className={clsx(
        "zl-popover pointer-events-auto flex w-full max-w-sm touch-pan-y items-start gap-3 px-4 py-3 text-sm transition-[opacity,transform] duration-200",
        item.leaving && "translate-y-2 opacity-0",
      )}
    >
      <Icon className={clsx("mt-0.5 size-[18px] shrink-0", COLOR[tone])} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="font-medium text-ink">{item.title}</div>
        {item.description && <div className="mt-0.5 text-ink-3">{item.description}</div>}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action!.onClick();
            onDone();
          }}
          className="zl-press -my-1 shrink-0 rounded-lg px-2.5 py-1 font-semibold text-pine hover:bg-pine-soft"
        >
          {item.action.label}
        </button>
      )}
      <button type="button" onClick={onDone} aria-label="关闭通知" className="zl-press -mr-1 shrink-0 rounded-md p-0.5 text-ink-3 hover:text-ink">
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

export function useToast() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast must be used inside <ToastProvider>");
  return c;
}
