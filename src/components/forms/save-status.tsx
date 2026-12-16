"use client";

import { clsx } from "clsx";
import { Check, CloudOff, HardDrive } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import type { SyncStatus } from "./use-draft-form";

/** Distinguishes "本机草稿" from "已同步"; never shows saved for a failed request. */
export function SaveStatus({ status }: { status: SyncStatus }) {
  const base = "inline-flex items-center gap-1.5 text-meta";
  switch (status.kind) {
    case "clean":
      return null;
    case "local":
      return (
        <span className={clsx(base, "text-ink-3")} role="status">
          <HardDrive className="size-3.5" aria-hidden="true" />
          本机草稿 · 未同步
        </span>
      );
    case "local-failed":
      return (
        <span className={clsx(base, "text-again")} role="alert">
          <CloudOff className="size-3.5" aria-hidden="true" />
          本机草稿保存失败，请尽快提交
        </span>
      );
    case "saving":
      return (
        <span className={clsx(base, "text-ink-3")} role="status">
          <Spinner className="size-3.5" />
          正在保存…
        </span>
      );
    case "saved":
      return (
        <span className={clsx(base, "text-pine")} role="status">
          <Check className="size-3.5" aria-hidden="true" />
          已同步
        </span>
      );
    case "error":
      return (
        <span className={clsx(base, "text-again")} role="alert">
          <CloudOff className="size-3.5" aria-hidden="true" />
          未保存：{status.message}
        </span>
      );
  }
}
