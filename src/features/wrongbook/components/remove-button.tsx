"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { callAction } from "@/lib/result";
import { removeFromWrongBookAction } from "../actions";

/** Marks a question as mastered and removes it from the wrong-answer book. */
export function RemoveFromWrongBook({ questionId }: { questionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await callAction(() => removeFromWrongBookAction([questionId]));
          if (res.ok) router.refresh();
        })
      }
      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-sm text-ink-3 hover:bg-good-soft hover:text-good disabled:opacity-50"
      aria-label="已掌握，移出错题本"
      title="已掌握，移出错题本"
    >
      <Check className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">移出</span>
    </button>
  );
}
