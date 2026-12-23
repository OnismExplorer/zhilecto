"use client";

import { ArchiveRestore, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RowCheck, SelectAllCheck, SelectionProvider, useSelection } from "@/components/content/selection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { ActionBar } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { callAction, type ActionResult } from "@/lib/result";
import { TRASH_NOUN, type TrashKind } from "@/lib/trash";
import { emptyTrashAction, purgeTrashAction, restoreTrashAction } from "../actions";
import { purgeWarning } from "./trash-actions";

export type TrashRow = { id: string; title: string; topicName: string | null; deletedLabel: string; daysLeft: number };

/** Runs a change of the trash, says what happened and refreshes the page. */
function useChange() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResult<{ changed: number }>>, done: (n: number) => string, after?: () => void) =>
    start(async () => {
      const res = await callAction(action);
      if (!res.ok) return void toast({ tone: "error", title: "操作没有完成", description: res.message });
      toast({ tone: "success", title: done(res.data.changed) });
      after?.();
      router.refresh();
    });
  return { run, pending };
}

export function EmptyTrashButton({ total }: { total: number }) {
  const confirm = useConfirm();
  const { run, pending } = useChange();
  return (
    <Button
      variant="danger"
      loading={pending}
      onClick={async () => {
        const ok = await confirm({
          title: "清空回收站？",
          description: `题目和知识点共 ${total} 项会被彻底删除，连同它们的复习记录、笔记和作答，无法恢复。`,
          confirmText: "清空",
          tone: "danger",
        });
        if (ok) run(emptyTrashAction, (n) => `已彻底删除 ${n} 项`);
      }}
    >
      <Trash2 className="size-4" aria-hidden="true" />
      清空回收站
    </Button>
  );
}

function TrashBar({ kind }: { kind: TrashKind }) {
  const s = useSelection();
  const confirm = useConfirm();
  const { run, pending } = useChange();
  const { unit } = TRASH_NOUN[kind];
  if (!s.selected.size) return null;
  const ids = [...s.selected];
  return (
    <ActionBar
      className="mt-3"
      summary={
        <span className="flex items-center gap-2">
          <span>
            已选 <span className="tabular font-semibold text-ink">{ids.length}</span> 项
          </span>
          <button type="button" onClick={s.clear} className="zl-press rounded-md p-1 text-ink-3 hover:text-ink" aria-label="取消选择">
            <X className="size-4" aria-hidden="true" />
          </button>
        </span>
      }
    >
      <Button size="sm" variant="primary" disabled={pending} onClick={() => run(() => restoreTrashAction({ kind, ids }), (n) => `已恢复 ${n} ${unit}`, s.clear)}>
        <ArchiveRestore className="size-4" aria-hidden="true" />
        恢复
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={async () => {
          if (await confirm({ title: `彻底删除 ${ids.length} ${unit}？`, description: purgeWarning(kind), confirmText: "彻底删除", tone: "danger" })) {
            run(() => purgeTrashAction({ kind, ids }), (n) => `已彻底删除 ${n} ${unit}`, s.clear);
          }
        }}
      >
        彻底删除
      </Button>
    </ActionBar>
  );
}

export function TrashList({ kind, rows }: { kind: TrashKind; rows: TrashRow[] }) {
  const { run, pending } = useChange();
  const { one } = TRASH_NOUN[kind];
  return (
    <SelectionProvider ids={rows.map((r) => r.id)}>
      <div className="mb-2 flex items-center px-1">
        <SelectAllCheck unit="项" />
      </div>
      <ul className="zl-tiles rounded-2xl border border-line bg-surface shadow-soft @5xl/page:grid-cols-2">
        {rows.map((r, i) => (
          <li key={r.id} className="animate-reveal flex items-center gap-3 px-4 py-3.5 sm:px-5" style={{ ["--i" as string]: Math.min(i, 10) }}>
            <RowCheck id={r.id} label={r.title.slice(0, 40)} />
            <div className="min-w-0 flex-1">
              <Link href={`/${kind === "question" ? "questions" : "knowledge"}/${r.id}`} className="line-clamp-2 text-sm leading-relaxed font-medium hover:text-pine">
                {r.title}
              </Link>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
                <span>{r.topicName ?? "未分类"}</span>
                <span>{r.deletedLabel}删除</span>
                <Badge tone={r.daysLeft <= 3 ? "warning" : "outline"}>还剩 {r.daysLeft} 天</Badge>
              </div>
            </div>
            <Button size="sm" variant="ghost" className="shrink-0" disabled={pending} aria-label={`恢复：${r.title.slice(0, 40)}`} onClick={() => run(() => restoreTrashAction({ kind, ids: [r.id] }), () => `已恢复${one}`)}>
              <ArchiveRestore className="size-4 max-sm:hidden" aria-hidden="true" />
              恢复
            </Button>
          </li>
        ))}
      </ul>
      <TrashBar kind={kind} />
    </SelectionProvider>
  );
}
