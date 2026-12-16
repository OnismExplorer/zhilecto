"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, WifiOff } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { clsx } from "clsx";

function offline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * What an error boundary shows: says whether it is the connection, offers a retry (which fetches
 * the segment again, unlike a plain re-render) and, outside the app shell, a way home.
 */
export function ErrorState({ error, retry, home, className }: { error: unknown; retry: () => void; home?: boolean; className?: string }) {
  useEffect(() => console.error(error), [error]);
  const disconnected = offline();
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <div role="alert" className={clsx("animate-reveal flex flex-col items-center px-6 text-center", className)}>
      {disconnected && <WifiOff className="mb-4 size-8 text-ink-3" aria-hidden="true" />}
      <h1 className="text-xl font-semibold">{disconnected ? "网络已断开" : "页面加载失败"}</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-3">
        {disconnected ? "连上网络后点「重试」即可，已保存的数据不会丢失。" : "可能是网络中断或服务器暂时不可用。已保存的数据不会丢失。"}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="primary" onClick={() => retry()}>
          <RotateCcw className="size-4" aria-hidden="true" />
          重试
        </Button>
        {home && (
          <Link href="/today" className={buttonClass("secondary", "md")}>
            回到今日
          </Link>
        )}
      </div>
      {digest && <p className="mt-6 font-mono text-xs text-ink-3">错误编号 {digest}</p>}
    </div>
  );
}
