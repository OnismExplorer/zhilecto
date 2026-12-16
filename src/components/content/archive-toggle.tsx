"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction, type ActionResult } from "@/lib/result";

/**
 * Archive / restore that answers at once: the button shows the new state while the server saves
 * it (and falls back by itself if saving fails), then offers 撤销 in a toast.
 */
export function ArchiveToggle({ archived, save, restoreLabel, noun }: { archived: boolean; save: (archived: boolean) => Promise<ActionResult<unknown>>; restoreLabel: string; noun: string }) {
  const router = useRouter();
  const toast = useToast();
  const [shown, setShown] = useOptimistic(archived);
  const [, start] = useTransition();

  const change = (next: boolean, undoable: boolean) =>
    start(async () => {
      setShown(next);
      const res = await callAction(() => save(next));
      if (!res.ok) {
        toast({ title: next ? "归档失败" : "恢复失败", description: res.message, tone: "error" });
        return;
      }
      router.refresh();
      toast({
        title: next ? `已归档这${noun}` : `已恢复这${noun}`,
        description: next ? "归档后不再出现在练习和复习里。" : undefined,
        tone: "success",
        action: undoable ? { label: "撤销", onClick: () => change(!next, false) } : undefined,
      });
    });

  return (
    <Button variant="ghost" aria-pressed={shown} onClick={() => change(!shown, true)}>
      {shown ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
      {shown ? restoreLabel : "归档"}
    </Button>
  );
}
