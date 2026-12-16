"use client";

import { RotateCcw } from "lucide-react";
import { ArchiveToggle } from "@/components/content/archive-toggle";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { resetProgressAction, setQuestionArchivedAction } from "../actions";

export function ArchiveButton({ questionId, archived }: { questionId: string; archived: boolean }) {
  return <ArchiveToggle archived={archived} save={(next) => setQuestionArchivedAction(questionId, next)} restoreLabel="恢复题目" noun="道题" />;
}

export function ResetProgressButton({ questionId, variant = "danger" }: { questionId: string; variant?: ButtonVariant }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!confirming) {
    return (
      <Button size="sm" variant={variant} onClick={() => setConfirming(true)}>
        <RotateCcw className="size-4" aria-hidden="true" />
        重置复习进度
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink-2">确定重置？</span>
      <Button
        size="sm"
        variant="destructive"
        loading={pending}
        onClick={() =>
          start(async () => {
            const res = await callAction(() => resetProgressAction(questionId));
            if (res.ok) {
              setConfirming(false);
              router.replace(`/questions/${questionId}`);
              router.refresh();
            } else setError(res.message);
          })
        }
      >
        确认重置
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
        取消
      </Button>
      {error && <span className="w-full text-xs text-again">{error}</span>}
    </div>
  );
}
