"use client";

import { Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { deleteExamAction } from "../actions";

export function DeleteExamButton({ examId, title }: { examId: string; title: string }) {
  const confirm = useConfirm();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`删除考试记录「${title}」`}
      onClick={async () => {
        if (!(await confirm({ title: "删除这条考试记录？", description: `「${title}」将被删除，错题本中的记录会保留。`, confirmText: "删除", tone: "danger" }))) return;
        startTransition(async () => {
          const res = await callAction(() => deleteExamAction(examId));
          if (!res.ok) return void toast({ title: "考试记录没有删除", description: res.message, tone: "error" });
          toast({ title: "已删除考试记录", tone: "success" });
          router.refresh();
        });
      }}
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-again-soft hover:text-again disabled:opacity-50"
    >
      <Trash2 className="size-4" aria-hidden="true" />
    </button>
  );
}
