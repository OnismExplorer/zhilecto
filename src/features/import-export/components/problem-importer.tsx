"use client";

import { clsx } from "clsx";
import { Check, CircleAlert, CircleStop, Images, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { TagInput } from "@/components/forms/tag-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { ActionBar } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { readProblemFiles, SOURCE_LABEL, type PackageProblem } from "@/lib/problem-package";
import { mdToPlain } from "@/lib/plain-text";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import type { QuestionInput } from "@/lib/validation/schemas";
import { importProblemAction, problemDuplicatesAction } from "../actions";
import type { DuplicateDecision } from "../csv";
import type { ProblemDuplicate, ProblemImportResult } from "../problem-service";
import { PreviewPager, PreviewToolbar, usePreviewList, type PreviewFilter } from "./preview-controls";

/** A problem of the package with what is to happen to it; its request id makes retries safe. */
type Row = PackageProblem & { requestId: string; duplicate: ProblemDuplicate | null };
type Outcome = { ok: true; result: ProblemImportResult } | { ok: false; message: string };
type Stage = { kind: "idle" } | { kind: "reading" } | { kind: "preview"; rows: Row[]; fileName: string } | { kind: "done"; rows: Row[]; fileName: string };

const DECISIONS: { value: DuplicateDecision; label: string }[] = [
  { value: "skip", label: "跳过" },
  { value: "overwrite", label: "更新已有的题" },
  { value: "keep_both", label: "另存一道" },
];
const COMPARISON_LABEL = { tokens: "逐项比较", "trim-end": "忽略末尾空白", exact: "精确比较", checker: "判题程序" } as const;
const DIFFICULTY_LABEL = { easy: "简单", medium: "中等", hard: "困难" } as const;

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const questionOf = (p: PackageProblem, topic: string, tags: string[]): QuestionInput => ({
  type: "coding",
  title: p.title,
  prompt: p.prompt,
  answerMd: p.answerMd,
  difficulty: p.difficulty,
  topic: topic.trim(),
  tags: [...new Map([...p.tags, ...tags].map((t) => [t.toLowerCase(), t])).values()].slice(0, LIMITS.tagsPerItem),
  sourceUrl: p.sourceUrl,
  sourceNote: `导入自 ${SOURCE_LABEL[p.source]} 题目包：${p.path}`.slice(0, LIMITS.sourceNoteMax),
  externalId: p.externalId ?? "",
  judgeCases: p.hidden,
  answerKey: { language: p.language, starter: "", starterMd: "", mode: "acm", timeLimitMs: p.timeLimitMs, memoryLimitMb: p.memoryLimitMb, comparison: p.comparison, ...(p.checker ? { checker: p.checker } : {}), samples: p.samples },
});

/**
 * Imports coding problems from Polygon, Hydro or ICPC packages. The archives are read in the
 * browser (test data can be hundreds of megabytes); only the problems chosen are sent, one at a time.
 */
export function ProblemImporter({ topics, tags: tagSuggestions }: { topics: string[]; tags: string[] }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [decisions, setDecisions] = useState<Record<string, DuplicateDecision>>({});
  const [topic, setTopic] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [progress, setProgress] = useState<{ done: number; total: number; title: string } | null>(null);
  const stop = useRef(false);
  useEffect(() => () => void (stop.current = true), []);

  async function onFiles(files: File[]) {
    setError(null);
    if (files.some((f) => !/\.zip$/i.test(f.name))) return setError("请选择 .zip 题目包（可以多选）。");
    setStage({ kind: "reading" });
    // Lets the page show that it is reading before a large archive keeps it busy.
    await new Promise((r) => setTimeout(r, 60));
    const read = await readProblemFiles(files).catch((e) => ({ problems: [], fatal: e instanceof Error ? e.message : String(e) }));
    if (read.fatal || !read.problems.length) {
      setStage({ kind: "idle" });
      return setError(read.fatal ?? "没有找到题目。");
    }
    const found = await callAction(() => problemDuplicatesAction(read.problems.map((p) => ({ externalId: p.externalId, title: p.title }))));
    if (!found.ok) {
      setStage({ kind: "idle" });
      return setError(found.message);
    }
    setOff(new Set());
    setDecisions({});
    setOutcomes({});
    setStage({ kind: "preview", fileName: files.map((f) => f.name).join("、").slice(0, 255), rows: read.problems.map((p, i) => ({ ...p, requestId: crypto.randomUUID(), duplicate: found.data[i] })) });
  }

  const decisionOf = (r: Row): DuplicateDecision => (r.duplicate ? (decisions[r.requestId] ?? "skip") : "keep_both");
  const willImport = (r: Row) => !r.error && !off.has(r.requestId) && !(r.duplicate && decisionOf(r) === "skip");

  async function importRows(rows: Row[], fileName: string, all: Row[]) {
    stop.current = false;
    setError(null);
    for (const [i, r] of rows.entries()) {
      if (stop.current) break;
      setProgress({ done: i, total: rows.length, title: r.title });
      const res = await callAction(() =>
        importProblemAction({ requestId: r.requestId, fileName, decision: decisionOf(r), question: questionOf(r, topic, tags), images: r.images.map((m) => ({ target: m.target, name: m.name, data: toBase64(m.bytes) })) }),
      );
      setOutcomes((o) => ({ ...o, [r.requestId]: res.ok ? { ok: true, result: res.data } : { ok: false, message: res.message } }));
    }
    setProgress(null);
    setStage({ kind: "done", rows: all, fileName });
    router.refresh();
  }

  const reset = () => setStage({ kind: "idle" });

  if (stage.kind === "done") return <Finished rows={stage.rows} outcomes={outcomes} progress={progress} onRetry={(rows) => void importRows(rows, stage.fileName, stage.rows)} onReset={reset} />;
  if (stage.kind === "preview")
    return (
      <Preview
        rows={stage.rows}
        willImport={willImport}
        decisionOf={decisionOf}
        onDecision={(ids, d) => setDecisions((all) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, d])) }))}
        off={off}
        setOff={setOff}
        topic={topic}
        setTopic={setTopic}
        tags={tags}
        setTags={setTags}
        topics={topics}
        tagSuggestions={tagSuggestions}
        progress={progress}
        error={error}
        onStop={() => (stop.current = true)}
        onReset={reset}
        onImport={() => {
          const chosen = stage.rows.filter(willImport);
          void importRows(chosen, stage.fileName, chosen);
        }}
      />
    );
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        <FileDrop accept=".zip,application/zip" multiple onFiles={onFiles} disabled={stage.kind === "reading"} hint="Polygon、Hydro 或 ICPC / Kattis 题目包（.zip，可多选，每个不超过 300 MB）；一个压缩包里可以有多道题" />
        {stage.kind === "reading" && (
          <p className="text-sm text-ink-3" role="status">
            正在读取题目包…
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      <aside className="space-y-4 text-sm leading-relaxed text-ink-3">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-semibold text-ink">从哪里导出</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>
              Polygon：题目的 Packages 页，下载 <b className="font-medium text-ink-2">Full</b>（Linux 或 Windows）包；Standard 包没有生成的测试点。
            </li>
            <li>Hydro：题库里选中题目后导出，或在题目的文件页下载。</li>
            <li>DOMjudge、Kattis 使用的 ICPC 题目包也可以。</li>
          </ul>
        </div>
        <details className="rounded-2xl border border-line bg-surface p-5">
          <summary className="cursor-pointer font-semibold text-ink marker:text-ink-3">会导入哪些内容</summary>
          <ul className="mt-3 list-disc space-y-1 pl-4">
            <li>题面（公式转成普通文字）、图片、样例、测试点、时间和内存限制、标签，主解答放进参考答案。</li>
            <li>testlib 的标准判题程序会转换；题目自带的 C++ 判题程序不能转换，会标出来。</li>
            <li>交互题、通信题、提交答案题不支持。</li>
            <li>每题最多 1000 个用例、4 MB，单个数据不超过 65536 字符，超出的不导入并说明数量。</li>
            <li>压缩包在浏览器里读取，只上传选中的题目。</li>
          </ul>
        </details>
      </aside>
    </div>
  );
}

const FILTERS: PreviewFilter<Row>[] = [
  { value: "all", label: "全部", test: () => true },
  { value: "new", label: "新题", test: (r) => !r.duplicate && !r.error },
  { value: "duplicate", label: "已有", test: (r) => !!r.duplicate && !r.error },
  { value: "notes", label: "需要留意", test: (r) => !!r.error || r.notes.length > 0 },
];

function Preview({
  rows,
  willImport,
  decisionOf,
  onDecision,
  off,
  setOff,
  topic,
  setTopic,
  tags,
  setTags,
  topics,
  tagSuggestions,
  progress,
  error,
  onStop,
  onReset,
  onImport,
}: {
  rows: Row[];
  willImport: (r: Row) => boolean;
  decisionOf: (r: Row) => DuplicateDecision;
  onDecision: (ids: string[], d: DuplicateDecision) => void;
  off: Set<string>;
  setOff: (s: Set<string>) => void;
  topic: string;
  setTopic: (v: string) => void;
  tags: string[];
  setTags: (v: string[]) => void;
  topics: string[];
  tagSuggestions: string[];
  progress: { done: number; total: number; title: string } | null;
  error: string | null;
  onStop: () => void;
  onReset: () => void;
  onImport: () => void;
}) {
  const list = usePreviewList(rows, FILTERS, (r) => `${r.title} ${r.path} ${r.tags.join(" ")}`);
  const count = rows.filter(willImport).length;
  const usable = rows.filter((r) => !r.error);
  const duplicates = usable.filter((r) => r.duplicate);
  const cases = useMemo(() => rows.reduce((n, r) => n + (r.error ? 0 : r.samples.length + r.hidden.length), 0), [rows]);
  const busy = !!progress;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(id);
    else next.add(id);
    setOff(next);
  };
  return (
    <div className="space-y-6 pb-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
        {(
          [
            ["题目", rows.length],
            ["将导入", count],
            ["已有", duplicates.length],
            ["用例", cases],
          ] as const
        ).map(([label, n], i) => (
          <div key={label} className="animate-reveal bg-surface px-4 py-3" style={{ ["--i" as string]: i }}>
            <div className="text-xs text-ink-3">{label}</div>
            <div className="tabular mt-0.5 text-xl font-semibold">{n}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-2">
        <Field label="专题（可选）" htmlFor="problems-topic">
          <SuggestInput id="problems-topic" placeholder="留空则为未分类" value={topic} onChange={setTopic} suggestions={topics} maxLength={LIMITS.topicNameMax} />
        </Field>
        <Field label="公共标签（可选，追加到每道题）" htmlFor="problems-tags">
          <TagInput id="problems-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
        </Field>
      </div>
      <section className="space-y-3" aria-label="题目预览">
        <PreviewToolbar
          list={list}
          filters={FILTERS}
          searchPlaceholder="按标题、路径或标签搜索"
          actions={
            <>
              {usable.length > 1 && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOff(off.size ? new Set() : new Set(usable.map((r) => r.requestId)))}>
                  {off.size ? "全选" : "全不选"}
                </Button>
              )}
              {duplicates.length > 1 && (
                <Select aria-label="已有的题怎么处理" value="" disabled={busy} onChange={(e) => e.target.value && onDecision(duplicates.map((r) => r.requestId), e.target.value as DuplicateDecision)} className="h-9! w-40! text-sm!">
                  <option value="">已有的题全部…</option>
                  {DECISIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              )}
            </>
          }
        />
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {list.visible.map((r, i) => (
            <li key={r.requestId} className={clsx("animate-reveal px-4 py-4", !willImport(r) && "bg-surface-2/50")} style={{ ["--i" as string]: Math.min(i, 12) }}>
              <div className="flex items-start gap-3">
                <Checkbox checked={!r.error && !off.has(r.requestId)} disabled={!!r.error || busy} onChange={(on) => toggle(r.requestId, on)} aria-label={`导入 ${r.title}`} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={clsx("min-w-0 font-medium [overflow-wrap:anywhere]", !willImport(r) && "text-ink-2")}>{r.title}</span>
                    <Badge tone="outline">{SOURCE_LABEL[r.source]}</Badge>
                    {r.externalId && <span className="font-mono text-xs text-ink-3 [overflow-wrap:anywhere]">{r.externalId.replace(/^\w+:/, "")}</span>}
                  </div>
                  {r.error ? (
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-again">
                      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                      {r.error}，不能导入
                    </p>
                  ) : (
                    <>
                      <p className="mt-1 line-clamp-2 text-sm text-ink-3">{mdToPlain(r.prompt, 200)}</p>
                      <p className="tabular mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                        <span>
                          样例 {r.samples.length} · 隐藏 {r.hidden.length}
                        </span>
                        <span>
                          {r.timeLimitMs} ms · {r.memoryLimitMb} MB
                        </span>
                        <span>{COMPARISON_LABEL[r.comparison]}</span>
                        <span>{DIFFICULTY_LABEL[r.difficulty]}</span>
                        {r.answerMd && <span>含参考解答（{LANGUAGE_LABEL[r.language]}）</span>}
                        {r.images.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Images className="size-3.5" aria-hidden="true" />
                            {r.images.length} 张图
                          </span>
                        )}
                      </p>
                      {r.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {r.tags.map((t) => (
                            <Badge key={t}>{t}</Badge>
                          ))}
                        </div>
                      )}
                      {r.duplicate && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-hard-soft px-3 py-2 text-xs text-hard">
                          <span className="min-w-0 flex-1">
                            {r.duplicate.by === "external_id" ? "这道题已经导入过" : "已有同名的编程题"}：
                            <Link href={`/questions/${r.duplicate.id}`} target="_blank" className="underline">
                              {r.duplicate.title.slice(0, 40)}
                            </Link>
                          </span>
                          <Select aria-label={`${r.title} 的处理方式`} value={decisionOf(r)} disabled={busy || off.has(r.requestId)} onChange={(e) => onDecision([r.requestId], e.target.value as DuplicateDecision)} className="h-8! w-36! bg-surface text-xs!">
                            {DECISIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                      )}
                      {r.notes.length > 0 && (
                        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-hard">
                          {r.notes.map((n) => (
                            <li key={n}>{n}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <PreviewPager list={list} />
      </section>
      {error && <Alert tone="error">{error}</Alert>}
      <ActionBar
        summary={
          progress ? (
            <span role="status">
              正在导入 <span className="tabular font-semibold text-ink">{progress.done + 1}</span> / {progress.total}：{progress.title}
            </span>
          ) : (
            <>
              将导入 <span className="tabular font-semibold text-ink">{count}</span> 道题
            </>
          )
        }
      >
        {busy ? (
          <Button variant="ghost" size="sm" onClick={onStop}>
            <CircleStop className="size-4" aria-hidden="true" />
            停止
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onReset}>
            <RotateCcw className="size-4" aria-hidden="true" />
            重新选择
          </Button>
        )}
        <Button variant="primary" disabled={!count} loading={busy} onClick={onImport}>
          确认导入
        </Button>
      </ActionBar>
    </div>
  );
}

const OUTCOME_LABEL = { created: "已导入", overwritten: "已更新", skipped: "已跳过" } as const;

function Finished({ rows, outcomes, progress, onRetry, onReset }: { rows: Row[]; outcomes: Record<string, Outcome>; progress: { done: number; total: number } | null; onRetry: (rows: Row[]) => void; onReset: () => void }) {
  const ok = rows.filter((r) => outcomes[r.requestId]?.ok);
  const left = rows.filter((r) => !outcomes[r.requestId]?.ok);
  const created = ok.filter((r) => (outcomes[r.requestId] as Extract<Outcome, { ok: true }>).result.outcome === "created").length;
  return (
    <div className="max-w-3xl space-y-6">
      <Alert tone={left.length ? "warning" : "success"} title={left.length ? `导入了 ${ok.length} 道题，还有 ${left.length} 道没有导入` : "题目包导入完成"}>
        新增 {created} 道 · 更新 {ok.length - created} 道。{ok.some((r) => r.notes.length > 0) && "标出的问题可以在题目的编辑页处理。"}
      </Alert>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface" aria-label="导入结果">
        {rows.map((r) => {
          const o = outcomes[r.requestId];
          return (
            <li key={r.requestId} className="px-4 py-3 text-sm">
              <div className="flex items-center gap-3">
                {o?.ok ? <Check className="size-4 shrink-0 text-good" aria-hidden="true" /> : <CircleAlert className="size-4 shrink-0 text-again" aria-hidden="true" />}
                {o?.ok ? (
                  <Link href={`/questions/${o.result.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">
                    {r.title}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                )}
                <span className={clsx("shrink-0 text-xs", o?.ok ? "text-ink-3" : "text-again")}>{o ? (o.ok ? OUTCOME_LABEL[o.result.outcome] : "失败") : "没有导入"}</span>
              </div>
              {o && !o.ok && <p className="mt-1 pl-7 text-xs text-again">{o.message}</p>}
              {o?.ok && [...r.notes, ...(o.result.unreadableImages ? [`${o.result.unreadableImages} 张图片的格式不支持`] : [])].map((n) => <p key={n} className="mt-1 pl-7 text-xs text-hard">{n}</p>)}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {left.length > 0 && (
          <Button variant="primary" loading={!!progress} onClick={() => onRetry(left)}>
            {progress ? `正在导入 ${progress.done + 1} / ${progress.total}` : `重试没有导入的 ${left.length} 道`}
          </Button>
        )}
        <Link href="/questions?types=coding" className={buttonClass(left.length ? "secondary" : "primary")}>
          查看编程题
        </Link>
        <Button variant="ghost" onClick={onReset} disabled={!!progress}>
          继续导入
        </Button>
      </div>
    </div>
  );
}
