"use client";

import { clsx } from "clsx";
import { Checkbox } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { FileAudio, ImageDown, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { callAction } from "@/lib/result";
import { formatBytes } from "../media";
import { deleteAttachmentsAction, localizeImagesAction } from "../actions";
import type { AttachmentUsage } from "../service";

type Item = {
  id: string;
  kind: "image" | "audio";
  mime: string;
  byteSize: number;
  fileName: string | null;
  createdAt: string;
  usage: AttachmentUsage[];
};

const usageHref = (u: AttachmentUsage) =>
  u.kind === "question" ? `/questions/${u.id}` : u.kind === "knowledge" ? `/knowledge/${u.id}` : `/interview/${u.id}`;

export function AttachmentManager({ items, used, quota }: { items: Item[]; used: number; quota: number }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string; details?: string[] } | null>(null);
  const [filter, setFilter] = useState<"all" | "unused">("all");
  const shown = items.filter((i) => filter === "all" || i.usage.length === 0);
  const pct = Math.min(100, (used / quota) * 100);

  const remove = (ids: string[], force: boolean) =>
    start(async () => {
      const res = await callAction(() => deleteAttachmentsAction(ids, force));
      if (res.ok) {
        setSelected(new Set());
        setMsg({ tone: "success", text: `已删除 ${res.data.deleted} 个附件。` });
        router.refresh();
      } else setMsg({ tone: "error", text: res.message });
    });

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">已用 {formatBytes(used)}</span>
          <span className="text-ink-3">共 {formatBytes(quota)}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="附件空间">
          <div className={clsx("h-full rounded-full", pct > 90 ? "bg-again" : "bg-pine")} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button
            variant="secondary"
            loading={pending}
            onClick={() =>
              start(async () => {
                setMsg({ tone: "info", text: "正在下载外链图片…" });
                const res = await callAction(() => localizeImagesAction());
                if (!res.ok) return setMsg({ tone: "error", text: res.message });
                const d = res.data;
                setMsg({
                  tone: d.failed.length ? "info" : "success",
                  text: d.found
                    ? `找到 ${d.found} 张外链图片，转存 ${d.saved} 张，更新 ${d.updatedQuestions} 道题和 ${d.updatedKnowledge} 条知识点。${d.remaining ? `还有 ${d.remaining} 张，可再次运行。` : ""}`
                    : "没有找到 HTTPS 外链图片。",
                  details: d.failed.map((f) => `${f.url}：${f.reason}`),
                });
                router.refresh();
              })
            }
          >
            <ImageDown className="size-4" aria-hidden="true" />
            转存外链图片
          </Button>
          <span className="text-meta text-ink-3">把 Markdown 中引用的 HTTPS 外链图片下载为私有附件，备份时一并保存，原链接失效也能显示。</span>
        </div>
      </section>

      {msg && (
        <Alert tone={msg.tone}>
          {msg.text}
          {!!msg.details?.length && (
            <ul className="mt-2 list-disc space-y-0.5 pl-4 break-all">
              {msg.details.slice(0, 10).map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      {items.length === 0 ? (
        <EmptyState title="还没有附件">在题目或知识点编辑器中粘贴、拖入图片，或点击工具栏的「图片」按钮上传。</EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 rounded-xl bg-paper-2 p-1 text-sm" role="tablist">
              {(["all", "unused"] as const).map((f) => (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={clsx("h-9 rounded-lg px-3", filter === f ? "bg-surface shadow-soft" : "text-ink-3")}
                >
                  {f === "all" ? `全部 ${items.length}` : `未使用 ${items.filter((i) => !i.usage.length).length}`}
                </button>
              ))}
            </div>
            {selected.size > 0 && (
              <Button
                variant="danger"
                loading={pending}
                onClick={async () => {
                  const ids = [...selected];
                  const referenced = items.filter((i) => selected.has(i.id) && i.usage.length).length;
                  if (referenced && !(await confirm({ title: `删除 ${ids.length} 个附件？`, description: `其中 ${referenced} 个仍被引用，删除后对应位置将无法显示。`, confirmText: "删除", tone: "danger" }))) return;
                  remove(ids, referenced > 0);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                删除所选（{selected.size}）
              </Button>
            )}
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((a) => (
              <li key={a.id} className={clsx("overflow-hidden rounded-2xl border bg-surface", selected.has(a.id) ? "border-pine" : "border-line")}>
                <label className="block cursor-pointer">
                  <div className="relative flex aspect-[4/3] items-center justify-center bg-paper-2">
                    {a.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/attachments/${a.id}`} alt={a.fileName ?? ""} loading="lazy" className="size-full object-cover" />
                    ) : (
                      <FileAudio className="size-8 text-ink-3" aria-hidden="true" />
                    )}
                    <Checkbox
                      className="absolute top-2 left-2"
                      checked={selected.has(a.id)}
                      aria-label={`选择 ${a.fileName ?? a.id}`}
                      onChange={(on) => {
                        const next = new Set(selected);
                        if (on) next.add(a.id);
                        else next.delete(a.id);
                        setSelected(next);
                      }}
                    />
                  </div>
                </label>
                <div className="space-y-1 p-3 text-meta">
                  <div className="truncate font-medium" title={a.fileName ?? undefined}>
                    {a.fileName ?? (a.kind === "image" ? "图片" : "录音")}
                  </div>
                  <div className="text-ink-3 tabular">
                    {formatBytes(a.byteSize)} · {new Date(a.createdAt).toLocaleDateString("zh-CN")}
                  </div>
                  {a.usage.length ? (
                    <div className="truncate text-ink-3">
                      用于{" "}
                      <Link href={usageHref(a.usage[0])} className="text-pine hover:underline">
                        {a.usage[0].title}
                      </Link>
                      {a.usage.length > 1 && ` 等 ${a.usage.length} 处`}
                    </div>
                  ) : (
                    <div className="text-hard">未被引用</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
