"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/choice";

const KEY = "zl:detail-answers";

/**
 * Hides the answer on the question page until asked (so the page can be used for a quick self
 * test); the choice to always show answers is remembered on this device.
 */
export function AnswerGate({ children, open = false }: { children: ReactNode; /** Shown from the start (e.g. "没想起来" from a reminder). */ open?: boolean }) {
  const [always, setAlways] = useState(false);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    let v = false;
    try {
      v = localStorage.getItem(KEY) === "show";
    } catch {
      /* storage unavailable */
    }
    const t = setTimeout(() => {
      setAlways(v);
      if (v) setShown(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const remember = (on: boolean) => {
    setAlways(on);
    if (on) setShown(true);
    try {
      localStorage.setItem(KEY, on ? "show" : "hide");
    } catch {
      /* storage unavailable */
    }
  };
  if (shown) {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setShown(false)} className="zl-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-ink-3 hover:bg-wash-2 hover:text-ink">
            <EyeOff className="size-4" aria-hidden="true" />
            隐藏答案
          </button>
          <Checkbox size="sm" checked={always} onChange={remember} label="总是显示答案" />
        </div>
        <div className="animate-reveal">{children}</div>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setShown(true)}
      data-spotlight
      className="zl-press group relative flex w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center hover:border-pine/40"
    >
      <span className="flex size-11 items-center justify-center rounded-2xl bg-pine-soft text-pine transition-transform duration-300 group-hover:scale-110">
        <Eye className="size-5" aria-hidden="true" />
      </span>
      <span className="font-medium">先想一想，再看答案</span>
      <span className="text-sm text-ink-3">要点、解析与易错提醒已隐藏 · 点击显示</span>
    </button>
  );
}
