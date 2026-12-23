"use client";

import { ArchiveRestore, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { TRASH_NOUN, trashDaysLeft, type TrashKind } from "@/lib/trash";
import { purgeTrashAction, restoreTrashAction } from "../actions";
import { useTrash } from "./use-trash";

/** 删除 on an item's own page: into the trash, back to the list. */
export function TrashButton({ kind, id, back }: { kind: TrashKind; id: string; back: string }) {
  const router = useRouter();
  const { trash, pending } = useTrash();
  return (
    <Button variant="danger-ghost" loading={pending} onClick={() => trash(kind, [id], () => router.push(back))}>
      <Trash2 className="size-4" aria-hidden="true" />
      删除
    </Button>
  );
}

/** What is lost with an item deleted for good (said before asking). */
export const purgeWarning = (kind: TrashKind) =>
  kind === "question"
    ? "题目的复习记录、笔记、错题记录，以及它在历次练习和考试中的作答都会一起删除，无法恢复。"
    : "知识点的正文、卡片复习记录和历史版本都会一起删除，无法恢复。关联的题目不受影响。";

/** Shown on the page of an item that is in the trash. */
export function TrashedNotice({ kind, id, deletedAt, now }: { kind: TrashKind; id: string; deletedAt: Date; now: Date }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const noun = TRASH_NOUN[kind];
  return (
    <Alert
      tone="warning"
      className="mb-6"
      title={`${noun.one}在回收站中`}
      actions={
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await callAction(() => restoreTrashAction({ kind, ids: [id] }));
                if (!res.ok) return void toast({ tone: "error", title: "恢复失败", description: res.message });
                toast({ tone: "success", title: `已恢复${noun.one}` });
                router.refresh();
              })
            }
          >
            <ArchiveRestore className="size-4" aria-hidden="true" />
            恢复
          </Button>
          <Button
            size="sm"
            variant="danger-ghost"
            disabled={pending}
            onClick={async () => {
              if (!(await confirm({ title: `彻底删除${noun.one}？`, description: purgeWarning(kind), confirmText: "彻底删除", tone: "danger" }))) return;
              start(async () => {
                const res = await callAction(() => purgeTrashAction({ kind, ids: [id] }));
                if (!res.ok) return void toast({ tone: "error", title: "没有删除", description: res.message });
                toast({ tone: "success", title: `已彻底删除${noun.one}` });
                router.replace("/manage/trash" + (kind === "knowledge" ? "?kind=knowledge" : ""));
              });
            }}
          >
            彻底删除
          </Button>
        </>
      }
    >
      还有 {trashDaysLeft(deletedAt, now)} 天会自动彻底删除。
      <Link href={`/manage/trash${kind === "knowledge" ? "?kind=knowledge" : ""}`} className="ml-1 text-pine hover:underline">
        打开回收站
      </Link>
    </Alert>
  );
}
