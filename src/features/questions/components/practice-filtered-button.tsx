"use client";

import { Headphones, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { startCustomSessionAction } from "@/features/practice/actions";

/** Starts a practice session from the current list filters (explicit topic practice). */
export function PracticeFilteredButton({ params, filtered, label }: { params: Record<string, string>; filtered: boolean; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [conflictId, setConflictId] = useState<string | null>(null);

  function start(size: number, replaceOpen = false) {
    setError(null);
    startTransition(async () => {
      const res = await callAction(() => startCustomSessionAction(params, size, replaceOpen));
      if (res.ok) router.push(`/practice/${res.data.sessionId}`);
      else if (res.code === "CONFLICT" && typeof res.openSessionId === "string") setConflictId(res.openSessionId);
      else setError(res.message);
    });
  }

  return (
    <div className="relative">
      <Button variant="soft" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Play className="size-4 fill-current" aria-hidden="true" />
        {label ?? (filtered ? "练习筛选结果" : "自由练习")}
      </Button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-[min(320px,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 shadow-float animate-reveal">
          <p className="text-sm font-medium">按当前筛选开始练习</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-3">
            优先到期题，其次新题，再其次其余题目。这里的自评同样会更新复习安排，且不受每日新题上限限制。
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[10, 20].map((n) => (
              <Button key={n} variant="secondary" loading={pending} onClick={() => start(n)}>
                最多 {n} 道
              </Button>
            ))}
          </div>
          <Link href={`/listen?${new URLSearchParams(Object.keys(params).length ? params : { from: "all" })}`} className={buttonClass("ghost", "sm", "mt-2 w-full")}>
            <Headphones className="size-4" aria-hidden="true" />
            不看屏幕，听这些题
          </Link>
          {error && <p className="mt-3 text-sm text-again">{error}</p>}
          {conflictId && (
            <Alert
              tone="warning"
              className="mt-3"
              actions={
                <>
                  <Link href={`/practice/${conflictId}`} className={buttonClass("secondary", "sm")}>
                    继续上次
                  </Link>
                  <Button size="sm" variant="ghost" onClick={() => start(10, true)}>
                    结束并新建
                  </Button>
                </>
              }
            >
              还有一次未结束的练习。
            </Alert>
          )}
        </div>
      )}
    </div>
  );
}
