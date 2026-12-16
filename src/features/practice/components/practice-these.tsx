"use client";

import { BookOpenCheck, Play, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { startQuestionsSessionAction } from "../actions";

/** Starts a practice session with the given questions; offers to end an unfinished one first. */
export function PracticeTheseButton({
  questionIds,
  label,
  variant = "secondary",
  size = "md",
  className,
  icon = "play",
  recite = false,
}: {
  questionIds: string[];
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  icon?: "play" | "retry" | "recite";
  /** 背题模式: answers are shown at once and each question is only rated. */
  recite?: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (replaceOpen: boolean) =>
    start(async () => {
      const res = await callAction(() => startQuestionsSessionAction(questionIds, replaceOpen, recite));
      if (res.ok) return router.push(`/practice/${res.data.sessionId}`);
      if (res.code === "CONFLICT" && typeof res.openSessionId === "string") {
        const ok = await confirm({ title: "还有一次未结束的练习", description: "同一时间只保留一次练习。结束它并开始这组题？", confirmText: "结束并开始", cancelText: "先不" });
        if (ok) run(true);
        return;
      }
      toast({ tone: "error", title: res.message });
    });
  const Icon = icon === "retry" ? RotateCcw : icon === "recite" ? BookOpenCheck : Play;
  return (
    <Button variant={variant} size={size} loading={pending} disabled={!questionIds.length} onClick={() => run(false)} className={className}>
      {!pending && <Icon className="size-4" aria-hidden="true" />}
      {label}
    </Button>
  );
}
