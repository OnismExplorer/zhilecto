"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Disclosure } from "@/components/ui/disclosure";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { formatDateTime } from "@/lib/time";
import type { ErrorEntry } from "@/lib/error-log";
import { clearErrorLogAction } from "../actions";

const SITE_TZ = "Asia/Shanghai";
export const KIND_LABEL = { server: "服务器错误", csp: "内容安全策略" } as const;

/** Search by 错误编号 or text, filter by kind (the page follows the URL). */
export function ErrorFilter({ q, kind, canClear = false }: { q: string; kind: string; canClear?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const go = (next: { q: string; kind: string }) => {
    const p = new URLSearchParams();
    if (next.q.trim()) p.set("q", next.q.trim());
    if (next.kind) p.set("kind", next.kind);
    const s = p.toString();
    router.push(s ? `/admin/errors?${s}` : "/admin/errors");
  };
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
      onSubmit={(e) => {
        e.preventDefault();
        go({ q: text, kind });
      }}
    >
      <SearchField value={text} onValueChange={setText} placeholder="错误编号、信息或路径" aria-label="搜索错误日志" className="w-full sm:max-w-sm sm:flex-1" />
      <div className="flex gap-2 sm:contents">
      <Select aria-label="按类型筛选" value={kind} clearable placeholder="全部类型" className="min-w-0 flex-1 sm:w-40 sm:flex-none" onChange={(e) => go({ q: text, kind: e.target.value })}>
        <option value="">全部类型</option>
        <option value="server">{KIND_LABEL.server}</option>
        <option value="csp">{KIND_LABEL.csp}</option>
      </Select>
      {canClear && <ClearButton />}
      </div>
    </form>
  );
}

function ClearButton() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="danger"
      loading={pending}
      onClick={async () => {
        if (!(await confirm({ title: "清空错误日志？", description: "全部记录都会删除，无法恢复。清空这一操作会写入操作日志。", confirmText: "清空", tone: "danger" }))) return;
        start(async () => {
          const res = await callAction(() => clearErrorLogAction());
          if (!res.ok) return void toast({ title: "清空失败", description: res.message, tone: "error" });
          toast({ title: `已清空 ${res.data} 条记录`, tone: "success" });
          router.refresh();
        });
      }}
    >
      <Trash2 className="size-4" aria-hidden="true" />
      清空
    </Button>
  );
}

/** One line per entry; the stack or the report opens below it. */
export function ErrorList({ rows }: { rows: ErrorEntry[] }) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-ink-3">没有记录。服务器出错或浏览器拦截了内容时会出现在这里。</p>;
  return (
    <ol className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="py-3">
          <Disclosure
            summaryClassName="w-full text-left"
            summary={
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                  <time className="tabular" dateTime={new Date(r.occurredAt).toISOString()}>
                    {formatDateTime(r.occurredAt, SITE_TZ)}
                  </time>
                  <Badge tone={r.kind === "server" ? "warning" : "neutral"}>{KIND_LABEL[r.kind]}</Badge>
                  {r.digest && <code className="font-mono">错误编号 {r.digest}</code>}
                  {r.path && (
                    <span className="break-all">
                      {r.method ? `${r.method} ` : ""}
                      {r.path}
                    </span>
                  )}
                </span>
                <span className="text-sm font-medium break-words text-ink">{r.message}</span>
              </span>
            }
          >
            <div className="mt-2 space-y-2">
              {r.route && <p className="text-xs text-ink-3">位置：{r.route}</p>}
              {r.detail ? (
                <pre className="max-h-80 overflow-auto rounded-xl bg-paper-2 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-2">{r.detail}</pre>
              ) : (
                <p className="text-xs text-ink-3">没有更多信息。</p>
              )}
            </div>
          </Disclosure>
        </li>
      ))}
    </ol>
  );
}
