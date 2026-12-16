"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { restoreRevisionAction } from "../actions";

/** Puts this version back (the current one goes into the history first). */
export function RestoreButton({ kind, itemId, revisionId, version, currentVersion, back }: { kind: "question" | "knowledge"; itemId: string; revisionId: string; version: number; currentVersion: number; back: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="primary"
      loading={pending}
      onClick={async () => {
        const ok = await confirm({
          title: `恢复到第 ${version} 版？`,
          description: "内容、专题与标签会变回这个版本；关联关系保持不变。当前内容会先保存到历史版本中，随时可以再换回来。",
          confirmText: "恢复",
        });
        if (!ok) return;
        start(async () => {
          const res = await callAction(() => restoreRevisionAction(kind, itemId, revisionId, currentVersion));
          if (!res.ok) return void toast({ title: "没能恢复", description: res.message, tone: "error" });
          toast({ title: `已恢复到第 ${version} 版`, tone: "success" });
          router.push(back);
        });
      }}
    >
      <RotateCcw className="size-4" aria-hidden="true" />
      恢复到这个版本
    </Button>
  );
}
