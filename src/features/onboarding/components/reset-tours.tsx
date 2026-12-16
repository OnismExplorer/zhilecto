"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { resetToursAction } from "../actions";
import { forgetSeenTours } from "./tour";

/** Asks for the first-run guides again: each shows the next time its part of the app is used. */
export function ResetTours() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await callAction(() => resetToursAction());
          if (!res.ok) return void toast({ tone: "error", title: res.message });
          forgetSeenTours();
          toast({ tone: "success", title: "新手指引已重置", description: "打开今日、练习、积分商城等页面时会再次出现。" });
          router.refresh();
        })
      }
    >
      {!pending && <RotateCcw className="size-4" aria-hidden="true" />}
      新手指引
    </Button>
  );
}
