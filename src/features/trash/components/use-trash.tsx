"use client";

import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { TRASH_DAYS, TRASH_NOUN, type TrashKind } from "@/lib/trash";
import { restoreTrashAction, trashAction } from "../actions";

/** Moves items to the trash and says so, with 撤销 (which puts them back as they were). */
export function useTrash() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const trash = useCallback(
    (kind: TrashKind, ids: string[], done?: () => void) =>
      start(async () => {
        const noun = TRASH_NOUN[kind];
        const res = await callAction(() => trashAction({ kind, ids }));
        if (!res.ok) return void toast({ tone: "error", title: "没有删除", description: res.message });
        toast({
          tone: "success",
          title: ids.length === 1 ? `已删除${noun.one}` : `已删除 ${res.data.changed} ${noun.unit}`,
          description: `在回收站保留 ${TRASH_DAYS} 天，期间可以恢复。`,
          action: {
            label: "撤销",
            onClick: async () => {
              const back = await callAction(() => restoreTrashAction({ kind, ids }));
              toast(back.ok ? { tone: "success", title: "已恢复" } : { tone: "error", title: "恢复失败", description: back.message });
              router.refresh();
            },
          },
        });
        done?.();
      }),
    [router, toast],
  );
  return { trash, pending };
}
