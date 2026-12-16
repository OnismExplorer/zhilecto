"use client";

import { useState, type ReactNode } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { nativeTicketAction } from "@/features/auth/handoff-actions";
import { nativeUrl, openNative } from "../bridge";

/**
 * Opens a native mini program page from the web-view. With `signIn`, the page receives a one-time
 * ticket and is signed in as the current user without asking again.
 */
export function NativeButton({
  page,
  params,
  signIn = false,
  replace = false,
  variant = "secondary",
  size = "md",
  className,
  children,
}: {
  page: string;
  params?: Record<string, string | null | undefined>;
  signIn?: boolean;
  replace?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          let ticket: string | undefined;
          if (signIn) {
            const res = await callAction(nativeTicketAction);
            if (!res.ok) return void toast({ tone: "error", title: res.message });
            ticket = res.data;
          }
          await openNative(nativeUrl(page, { ...params, ticket }), replace ? "redirectTo" : "navigateTo");
        } catch {
          toast({ tone: "error", title: "没有打开小程序页面", description: "请更新微信后重试，或在电脑浏览器中完成。" });
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}
