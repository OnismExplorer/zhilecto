"use client";

import { clsx } from "clsx";
import { ImageOff, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { TagInput } from "@/components/forms/tag-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { ActionBar } from "@/components/ui/feedback";
import { PreviewPager, PreviewToolbar, usePreviewList, type PreviewFilter } from "./preview-controls";
import { LIMITS } from "@/lib/validation/limits";
import type { BatchPreview, BatchResult } from "../import-service";
import { resolveMarkdownTaxonomy } from "../markdown";

type Stage =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "preview"; files: File[]; preview: BatchPreview; requestId: string }
  | { kind: "done"; result: BatchResult & { replayed: boolean } };

async function post<T>(mode: "preview" | "commit", files: File[], extra: Record<string, string> = {}) {
  const body = new FormData();
  for (const f of files) body.append("files", f);
  for (const [k, v] of Object.entries(extra)) body.append(k, v);
  let res: Response;
  try {
    res = await fetch(`/api/import/knowledge?mode=${mode}`, { method: "POST", body });
  } catch {
    return { ok: false as const, message: "网络连接失败，请检查网络后重试。" };
  }
  const json = (await res.json().catch(() => null)) as { ok: boolean; data?: T; message?: string } | null;
  if (!res.ok || !json?.ok) return { ok: false as const, message: json?.message ?? "服务器暂时无法完成操作，请稍后重试。" };
  return { ok: true as const, data: json.data as T };
}

export function MarkdownBatchImporter({ topics, tags: tagSuggestions, start, onLeave }: { topics: string[]; tags: string[]; /** Files that are already chosen (a converted document): goes straight to the preview. */ start?: File[]; onLeave?: () => void }) {
  const [stage, setStage] = useState<Stage>({ kind: start ? "reading" : "idle" });
  const [error, setError] = useState<string | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [topic, setTopic] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [committing, setCommitting] = useState(false);

  async function onFiles(files: File[]) {
    setError(null);
    const zips = files.filter((f) => /\.zip$/i.test(f.name));
    if (zips.length && files.length > 1) return setError("压缩包请单独选择；或者选择多个 .md 文件。");
    if (!zips.length && files.some((f) => !/\.(md|markdown)$/i.test(f.name))) return setError("只支持 .md 文件或一个 .zip 压缩包。");
    if (zips[0] && zips[0].size > LIMITS.zipImportMaxBytes) return setError("压缩包超过 50 MB，请拆分后导入。");
    setStage({ kind: "reading" });
    const res = await post<BatchPreview>("preview", files);
    if (!res.ok) {
      setStage({ kind: "idle" });
      return setError(res.message);
    }
    // Duplicates (by title) are skipped by default; the user can include them as new items.
    setSkip(new Set(res.data.docs.filter((d) => d.duplicateOf || d.error).map((d) => d.path)));
    setStage({ kind: "preview", files, preview: res.data, requestId: crypto.randomUUID() });
  }

  const started = useRef(false);
  const begin = useEffectEvent(() => void onFiles(start!));
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    begin();
  }, [start]);
  const reset = () => (onLeave ? onLeave() : setStage({ kind: "idle" }));

  async function commit() {
    if (stage.kind !== "preview") return;
    setCommitting(true);
    setError(null);
    const res = await post<BatchResult & { replayed: boolean }>("commit", stage.files, {
      requestId: stage.requestId,
      skip: JSON.stringify([...skip]),
      topic,
      tags: JSON.stringify(tags),
    });
    setCommitting(false);
    if (res.ok) setStage({ kind: "done", result: res.data });
    else setError(res.message);
  }

  if (stage.kind === "done") {
    const r = stage.result;
    return (
      <div className="max-w-2xl space-y-6">
        <Alert tone="success" title="批量导入完成">
          新增 {r.created} 条知识点 · 跳过 {r.skipped} · 转存图片 {r.images} 张
          {r.missingImages > 0 && ` · ${r.missingImages} 处图片引用未找到文件`}
          {r.failed > 0 && ` · ${r.failed} 个文件有错误未导入`}
          {r.replayed && "（重复提交，返回首次结果）"}
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Link href="/knowledge" className={buttonClass("primary")}>
            查看知识库
          </Link>
          <Button variant="secondary" onClick={reset}>
            继续导入
          </Button>
        </div>
      </div>
    );
  }

  if (start && stage.kind !== "preview") {
    return (
      <div className="space-y-4">
        {error ? <Alert tone="error" actions={<Button size="sm" onClick={reset}>返回修改</Button>}>{error}</Alert> : <p className="flex items-center gap-2 text-sm text-ink-3"><Spinner className="size-4" />正在准备预览…</p>}
      </div>
    );
  }
  if (stage.kind !== "preview") {
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <FileDrop
            accept=".md,.markdown,text/markdown,.zip,application/zip"
            multiple
            onFiles={onFiles}
            disabled={stage.kind === "reading"}
            hint={`多个 .md 文件，或一个包含 Markdown 与图片的 .zip（≤ 50 MB）· 最多 ${LIMITS.markdownBatchMaxFiles} 篇`}
          />
          {stage.kind === "reading" && <p className="text-sm text-ink-3">正在解析…</p>}
          {error && <Alert tone="error">{error}</Alert>}
        </div>
        <aside className="rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-ink-3">
          <h2 className="font-semibold text-ink">规则</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>每个 .md 文件对应一条知识点，标题规则与单篇导入相同。</li>
            <li>自动读取文件开头 YAML 中的 topic 和 tags，分别作为专题与标签。</li>
            <li>统一专题留空时使用各篇专题；填写后覆盖。公共标签会追加到各篇标签中并去重。</li>
            <li>压缩包中被引用的图片（相对路径或 Obsidian 的 ![[图片]] 写法）会转存为附件。</li>
            <li>与已有知识点同名的文件默认跳过，可以改为导入为新的一条。</li>
            <li>确认后在一个事务中写入，失败不会留下半套数据。</li>
          </ul>
        </aside>
      </div>
    );
  }

  return <BatchPreviewView stage={stage} skip={skip} setSkip={setSkip} topic={topic} setTopic={setTopic} tags={tags} setTags={setTags} topics={topics} tagSuggestions={tagSuggestions} error={error} committing={committing} onCommit={commit} onReset={reset} />;
}

type Doc = BatchPreview["docs"][number];

const DOC_FILTERS: PreviewFilter<Doc & { skipped: boolean }>[] = [
  { value: "all", label: "全部", test: () => true },
  { value: "import", label: "将导入", test: (d) => !d.error && !d.skipped },
  { value: "skipped", label: "已跳过", test: (d) => !d.error && d.skipped },
  { value: "duplicate", label: "同名", test: (d) => !!d.duplicateOf },
  { value: "error", label: "有问题", test: (d) => !!d.error || d.imagesMissing.length > 0 },
];

function BatchPreviewView({
  stage,
  skip,
  setSkip,
  topic,
  setTopic,
  tags,
  setTags,
  topics,
  tagSuggestions,
  error,
  committing,
  onCommit,
  onReset,
}: {
  stage: Extract<Stage, { kind: "preview" }>;
  skip: Set<string>;
  setSkip: (s: Set<string>) => void;
  topic: string;
  setTopic: (v: string) => void;
  tags: string[];
  setTags: (v: string[]) => void;
  topics: string[];
  tagSuggestions: string[];
  error: string | null;
  committing: boolean;
  onCommit: () => void;
  onReset: () => void;
}) {
  const { preview } = stage;
  const docs = useMemo(() => preview.docs.map((d) => ({ ...d, skipped: skip.has(d.path) })), [preview.docs, skip]);
  const importable = docs.filter((d) => !d.error);
  const selected = importable.filter((d) => !d.skipped).length;
  const taxonomies = useMemo(() => new Map(preview.docs.map((d) => [d.path, resolveMarkdownTaxonomy(d, { topic, tags })])), [preview.docs, topic, tags]);
  const hasTaxonomyError = importable.some((d) => !d.skipped && taxonomies.get(d.path)?.error);
  const list = usePreviewList(docs, DOC_FILTERS, (d) => `${d.title} ${d.path}`);
  const setMany = (paths: string[], include: boolean) => {
    const next = new Set(skip);
    for (const p of paths) {
      if (include) next.delete(p);
      else next.add(p);
    }
    setSkip(next);
  };
  const pagePaths = list.visible.filter((d) => !d.error).map((d) => d.path);
  const pageAllOn = pagePaths.length > 0 && pagePaths.every((p) => !skip.has(p));
  const pageSomeOn = pagePaths.some((p) => !skip.has(p));
  const images = preview.docs.reduce((n, d) => n + d.imagesFound, 0);

  return (
    <div className="space-y-6 pb-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
        {[
          ["文件", preview.docs.length],
          ["将导入", selected],
          ["同名", preview.docs.filter((d) => d.duplicateOf).length],
          ["图片", images],
        ].map(([label, n], i) => (
          <div key={label} className="animate-reveal bg-surface px-4 py-3" style={{ ["--i" as string]: i }}>
            <div className="text-xs text-ink-3">{label}</div>
            <div className="tabular mt-0.5 text-xl font-semibold">{n}</div>
          </div>
        ))}
      </div>
      {preview.ignored > 0 && <p className="-mt-3 text-xs text-ink-3">已忽略 {preview.ignored} 个非 Markdown / 图片文件。</p>}
      {preview.fatal && <Alert tone="error">{preview.fatal}</Alert>}
      {!preview.fatal && (
        <>
          <div className="grid gap-4 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-2">
            <Field label="统一专题（可选，覆盖文件专题）" htmlFor="batch-topic">
              <SuggestInput id="batch-topic" placeholder="留空时自动使用各篇专题" value={topic} onChange={setTopic} suggestions={topics} maxLength={LIMITS.topicNameMax} />
            </Field>
            <Field label="公共标签（可选，追加并去重）" htmlFor="batch-tags">
              <TagInput id="batch-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
            </Field>
          </div>
          <section className="space-y-3">
            <PreviewToolbar
              list={list}
              filters={DOC_FILTERS}
              searchPlaceholder="按标题或路径搜索"
              actions={
                <>
                  <Button size="sm" variant="ghost" onClick={() => setMany(importable.map((d) => d.path), true)}>
                    全选
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setMany(importable.map((d) => d.path), false)}>
                    全不选
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSkip(new Set(importable.filter((d) => d.duplicateOf).map((d) => d.path)))}>
                    只导入不重名的
                  </Button>
                </>
              }
            />
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="flex items-center gap-3 border-b border-line bg-surface-2/70 px-4 py-2.5 text-xs text-ink-3">
                <Checkbox size="sm" checked={pageAllOn} indeterminate={!pageAllOn && pageSomeOn} onChange={(on) => setMany(pagePaths, on)} aria-label="选择本页全部" />
                <span>本页 {list.visible.length} 篇</span>
              </div>
              <ul className="divide-y divide-line">
                {list.visible.map((d, i) => {
                  const tax = taxonomies.get(d.path);
                  return (
                    <li key={d.path} className={clsx("animate-reveal flex gap-3 px-4 py-3", d.error && "bg-again-soft/40", d.skipped && !d.error && "opacity-60")} style={{ ["--i" as string]: Math.min(i, 12) }}>
                      <span className="mt-0.5">
                        <Checkbox disabled={!!d.error} checked={!d.error && !d.skipped} aria-label={`导入 ${d.title}`} onChange={(on) => setMany([d.path], on)} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium break-all">{d.title}</span>
                          {d.duplicateOf && <Badge tone="warning">{d.duplicateOf === "batch" ? "与本批文件同名" : "已有同名知识点"}</Badge>}
                          {d.imagesFound > 0 && <Badge>图片 {d.imagesFound}</Badge>}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-ink-3">
                          {d.path} · {d.bodyChars.toLocaleString()} 字符{d.titleFromFile && " · 无一级标题，使用文件名"}
                        </div>
                        {d.summary && <p className="mt-1 line-clamp-1 text-sm text-ink-2">{d.summary}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                          <span>专题：{tax?.topic || "未分类"}</span>
                          {tax?.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}
                        </div>
                        {tax?.error && <p className="mt-1 text-sm text-again">{tax.error}</p>}
                        {d.error && <p className="mt-1 text-sm text-again">{d.error}</p>}
                        {d.imagesMissing.length > 0 && (
                          <p className="mt-1 flex items-start gap-1.5 text-xs text-hard">
                            <ImageOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            <span className="break-all">
                              未找到图片：{d.imagesMissing.slice(0, 3).join("、")}
                              {d.imagesMissing.length > 3 && ` 等 ${d.imagesMissing.length} 处`}
                            </span>
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <PreviewPager list={list} />
          </section>
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <ActionBar
        summary={
          <>
            已选 <span className="tabular font-semibold text-ink">{selected}</span> / {importable.length} 篇
            {hasTaxonomyError && <span className="ml-2 text-again">有篇目的专题或标签需要修正</span>}
          </>
        }
      >
        <Button variant="ghost" size="sm" onClick={onReset} aria-label="重新选择">
          <RotateCcw className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">重新选择</span>
        </Button>
        <Button variant="primary" loading={committing} disabled={!!preview.fatal || selected === 0 || hasTaxonomyError} onClick={onCommit}>
          导入 {selected} 篇
        </Button>
      </ActionBar>
    </div>
  );
}
