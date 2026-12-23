"use client";

import { clsx } from "clsx";
import { Download, FileText, RotateCcw } from "lucide-react";
import { ActionBar } from "@/components/ui/feedback";
import { TYPE_LABEL } from "@/lib/question-types";
import { PreviewPager, PreviewToolbar, usePreviewList, type PreviewFilter } from "./preview-controls";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import { commitQuestionImportAction, previewQuestionImportAction } from "../actions";
import type { DuplicateDecision } from "../csv";
import type { CsvPreview, ImportResult } from "../import-service";
import { scrollArea } from "@/components/ui/scroll-area";
import { mdToPlain } from "@/lib/plain-text";

const DECISION_LABEL: Record<DuplicateDecision, string> = { skip: "跳过", overwrite: "覆盖内容", keep_both: "保留两份" };

type Source = { format: "csv"; text: string } | { format: "xlsx" | "apkg"; data: string };

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

type Stage =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "preview"; fileName: string; source: Source; preview: CsvPreview; requestId: string }
  | { kind: "done"; result: ImportResult & { replayed: boolean }; fileName: string };

export function CsvImporter() {
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [defaultDecision, setDefaultDecision] = useState<DuplicateDecision>("skip");
  const [decisions, setDecisions] = useState<Record<string, DuplicateDecision>>({});
  const [committing, setCommitting] = useState(false);

  const errorList = usePreviewList(stage.kind === "preview" ? stage.preview.errors : [], ERROR_FILTERS, (e) => `${e.line} ${e.column ?? ""} ${e.message}`);

  async function onFile(file: File) {
    setError(null);
    setDecisions({});
    const isAnki = /\.(apkg|colpkg)$/i.test(file.name);
    const isXlsx = /\.xlsx$/i.test(file.name) || isAnki;
    if (!isXlsx && !/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError(/\.xls$/i.test(file.name) ? "旧版 .xls 格式不受支持，请在 Excel 中另存为 .xlsx 或 CSV UTF-8。" : "请选择 .csv、.xlsx 或 Anki 的 .apkg 文件。");
      return;
    }
    if (file.size > (isXlsx ? LIMITS.xlsxMaxBytes : LIMITS.csvMaxBytes)) {
      setError(`文件超过 ${isXlsx ? 10 : 5} MB，请拆分后分批导入。`);
      return;
    }
    setStage({ kind: "reading" });
    const source: Source = isXlsx ? { format: isAnki ? "apkg" : "xlsx", data: toBase64(await file.arrayBuffer()) } : { format: "csv", text: await file.text() };
    const res = await callAction(() => previewQuestionImportAction(source));
    if (!res.ok) {
      setStage({ kind: "idle" });
      setError(res.message);
      return;
    }
    // One stable request id per previewed file: retries reuse it and never double-insert.
    setStage({ kind: "preview", fileName: file.name, source, preview: res.data, requestId: crypto.randomUUID() });
  }

  async function commit() {
    if (stage.kind !== "preview") return;
    setCommitting(true);
    setError(null);
    const res = await callAction(() =>
      commitQuestionImportAction({ requestId: stage.requestId, source: stage.source, fileName: stage.fileName, decisions, defaultDecision }),
    );
    setCommitting(false);
    if (res.ok) setStage({ kind: "done", result: res.data, fileName: stage.fileName });
    else setError(`${res.message}${res.code === "ERROR" ? " 可以直接重试，不会重复导入。" : ""}`);
  }

  if (stage.kind === "done") {
    const r = stage.result;
    return (
      <div className="max-w-2xl space-y-6">
        <Alert tone="success" title={`「${stage.fileName}」导入完成`}>
          新增 {r.created} 道 · 覆盖 {r.overwritten} 道 · 跳过 {r.skipped} 道{r.replayed && "（重复提交，返回首次结果）"}
        </Alert>
        {r.answerChanged.length > 0 && (
          <Alert tone="info" title={`${r.answerChanged.length} 道题的答案被覆盖`}>
            它们的学习记录已保留。若希望从头复习，可在题目详情页单独重置进度。
          </Alert>
        )}
        <div className="flex flex-wrap gap-3">
          <Link href="/questions" className={buttonClass("primary")}>
            查看题库
          </Link>
          <Link href="/today" className={buttonClass("secondary")}>
            去今日练习
          </Link>
          <Button variant="ghost" onClick={() => setStage({ kind: "idle" })}>
            继续导入
          </Button>
        </div>
      </div>
    );
  }

  const p = stage.kind === "preview" ? stage.preview : null;
  // Errors are paged too (a broken file can have hundreds).
  const blocked = !!p && (!!p.fatal || p.errors.length > 0 || p.rows.length === 0);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-6">
        {/* The order of things: template → fill it in → upload, check the preview, confirm. */}
        <ol className="grid gap-3 sm:grid-cols-3" aria-label="导入步骤">
          <Step n={1} title="下载模板" done={stage.kind === "preview"}>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href="/templates/zhilecto-questions-template.xlsx" download className={buttonClass("secondary", "sm")}>
                <Download className="size-4" aria-hidden="true" />
                Excel 模板
              </a>
              <a href="/templates/zhilecto-questions-template.csv" download className={buttonClass("ghost", "sm")}>
                <Download className="size-4" aria-hidden="true" />
                CSV 模板
              </a>
            </div>
          </Step>
          <Step n={2} title="按模板填表" done={stage.kind === "preview"}>
            <p className="mt-1 text-xs leading-relaxed text-ink-3">每行一道题，至少填「题干」和「答案」两列，其余可空。</p>
          </Step>
          <Step n={3} title="上传，预览后确认" current={stage.kind === "preview"}>
            <p className="mt-1 text-xs leading-relaxed text-ink-3">预览不写入数据；确认后才导入，有错误会逐行指出。</p>
          </Step>
        </ol>
        {stage.kind !== "preview" && (
          <FileDrop
            accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.apkg"
            onFile={onFile}
            disabled={stage.kind === "reading"}
            hint={`CSV（UTF-8，≤ 5 MB）、Excel .xlsx（第一个工作表，≤ 10 MB）或 Anki 牌组 .apkg（≤ 10 MB）· 表格单次最多 ${LIMITS.csvMaxRows} 行`}
          />
        )}
        {stage.kind === "reading" && <p className="text-sm text-ink-3">正在读取并校验…</p>}
        {error && <Alert tone="error">{error}</Alert>}

        {stage.kind === "preview" && p && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="size-5 shrink-0 text-pine" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{stage.fileName}</div>
                  <div className="text-xs text-ink-3">
                    {p.fatal ? "无法解析" : `${p.rows.length} 行有效 · ${p.errors.length} 处错误 · ${p.duplicateCount} 道疑似重复`}
                  </div>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setStage({ kind: "idle" })}>
                <RotateCcw className="size-4" aria-hidden="true" />
                重新选择
              </Button>
            </div>

            {p.fatal && <Alert tone="error" title="文件无法导入">{p.fatal}</Alert>}
            {p.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {w}
              </Alert>
            ))}
            {p.errors.length > 0 && (
              <section>
                <Alert tone="error" title={`发现 ${p.errors.length} 处错误，修正后重新上传`}>
                  有阻断错误时不能确认导入，以免只导入一部分。
                </Alert>
                <div className={clsx("mt-3 rounded-2xl border border-line bg-surface", scrollArea("x", { fade: false }))}>
                  <table className="w-full min-w-[480px] text-sm">
                    <thead className="bg-surface-2 text-left text-xs text-ink-3">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">行号</th>
                        <th className="px-4 py-2.5 font-medium">列</th>
                        <th className="px-4 py-2.5 font-medium">原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {errorList.visible.map((e, i) => (
                        <tr key={i}>
                          <td className="tabular px-4 py-2.5 font-medium">第 {e.line} 行</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-ink-2">{e.column ?? "—"}</td>
                          <td className="px-4 py-2.5 text-again">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PreviewPager list={errorList} className="mt-2" />
              </section>
            )}

            {!p.fatal && p.rows.length > 0 && (
              <PreviewRows
                rows={p.rows}
                duplicateCount={p.duplicateCount}
                decisions={decisions}
                setDecisions={setDecisions}
                defaultDecision={defaultDecision}
                setDefaultDecision={setDefaultDecision}
              />
            )}

            <ActionBar summary={blocked ? <span className="text-again">存在阻断问题，无法确认</span> : <>将处理 <span className="tabular font-semibold text-ink">{p.rows.length}</span> 行</>}>
              <Button variant="ghost" size="sm" onClick={() => setStage({ kind: "idle" })}>
                重新选择
              </Button>
              <Button variant="primary" disabled={blocked} loading={committing} onClick={commit}>
                确认导入
              </Button>
            </ActionBar>
          </>
        )}
      </div>

      <aside className="space-y-4 text-sm">
        <div className="rounded-2xl border border-line bg-surface p-5 leading-relaxed text-ink-3">
          <h2 className="font-semibold text-ink">其他格式</h2>
          <p className="mt-2">
            Anki 牌组 .apkg 也可以直接上传到这里。Markdown 笔记请用上方的「单篇 Markdown」或「批量 Markdown / ZIP」。
          </p>
        </div>
        {/* Column names and duplicate rules: there when wanted, out of the way otherwise. */}
        <details className="group rounded-2xl border border-line bg-surface p-5 leading-relaxed text-ink-3">
          <summary className="cursor-pointer font-semibold text-ink marker:text-ink-3">列说明与重复处理</summary>
          <p className="mt-3">
            必填列 <code className="rounded bg-paper-2 px-1 font-mono text-xs">prompt</code>（题干）、
            <code className="rounded bg-paper-2 px-1 font-mono text-xs">answer_md</code>（答案）；标签用 <code className="font-mono">|</code> 分隔；难度为 easy / medium / hard，缺省 medium。
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-4">
            <li>有 external_id 时按它匹配；否则按题干完全相同提示疑似重复。</li>
            <li>默认跳过；覆盖内容会保留学习记录；保留两份会生成新题并清空冲突的 external_id。</li>
            <li>可用 knowledge_titles 列关联知识点，多个完整标题用 | 分隔；请先导入知识点，同名有歧义时会提示。</li>
            <li>Excel 中的公式只读取计算结果，不会执行。</li>
          </ul>
        </details>
      </aside>
    </div>
  );
}

function Step({ n, title, done, current, children }: { n: number; title: string; done?: boolean; current?: boolean; children: ReactNode }) {
  return (
    <li aria-current={current ? "step" : undefined} className={clsx("rounded-2xl border bg-surface p-4", current ? "border-pine/40" : "border-line")}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className={clsx("flex size-6 shrink-0 items-center justify-center rounded-full text-xs tabular", done ? "bg-pine-soft text-pine" : current ? "bg-pine text-on-pine" : "bg-paper-2 text-ink-2")} aria-hidden="true">
          {n}
        </span>
        {title}
      </div>
      {children}
    </li>
  );
}

type Row = CsvPreview["rows"][number];
const ERROR_FILTERS: PreviewFilter<CsvPreview["errors"][number]>[] = [{ value: "all", label: "全部错误", test: () => true }];
const ROW_FILTERS: PreviewFilter<Row>[] = [
  { value: "all", label: "全部", test: () => true },
  { value: "new", label: "新增", test: (r) => !r.duplicate },
  { value: "duplicate", label: "疑似重复", test: (r) => !!r.duplicate },
  { value: "linked", label: "关联知识点", test: (r) => !!r.knowledgeTitles?.length },
];

function PreviewRows({
  rows,
  duplicateCount,
  decisions,
  setDecisions,
  defaultDecision,
  setDefaultDecision,
}: {
  rows: Row[];
  duplicateCount: number;
  decisions: Record<string, DuplicateDecision>;
  setDecisions: (fn: (d: Record<string, DuplicateDecision>) => Record<string, DuplicateDecision>) => void;
  defaultDecision: DuplicateDecision;
  setDefaultDecision: (d: DuplicateDecision) => void;
}) {
  const list = usePreviewList(rows, ROW_FILTERS, (r) => `${r.line} ${r.prompt} ${r.topic} ${r.tags.join(" ")}`);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">预览</h2>
        {duplicateCount > 0 && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            重复题默认
            <Select value={defaultDecision} onChange={(e) => setDefaultDecision(e.target.value as DuplicateDecision)} className="h-9 w-auto! text-sm" aria-label="重复题默认处理">
              {(Object.keys(DECISION_LABEL) as DuplicateDecision[]).map((d) => (
                <option key={d} value={d}>
                  {DECISION_LABEL[d]}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <PreviewToolbar list={list} filters={ROW_FILTERS} searchPlaceholder="按题干、专题或标签搜索" />
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {list.visible.map((r, i) => (
          <li key={r.line} className="animate-reveal px-4 py-3" style={{ ["--i" as string]: Math.min(i, 12) }}>
            <div className="flex items-start gap-3">
              <span className="tabular mt-0.5 w-12 shrink-0 text-xs text-ink-3">第 {r.line} 行</span>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium">{mdToPlain(r.prompt, 300)}</p>
                {!!r.knowledgeTitles?.length && <p className="mt-1 text-xs text-ink-3">关联知识点：{r.knowledgeTitles.join("、")}</p>}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {r.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[r.type]}</Badge>}
                  <Badge tone="pine">{r.topic || "未分类"}</Badge>
                  {r.tags.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
                {r.duplicate && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-hard-soft px-3 py-2 text-xs text-hard">
                    <span className="min-w-0 flex-1">
                      {r.duplicate.kind === "external_id" ? `external_id 已存在` : "疑似重复（题干完全相同）"}：
                      <Link href={`/questions/${r.duplicate.existingId}`} target="_blank" className="underline">
                        {r.duplicate.existingPrompt.slice(0, 40)}
                      </Link>
                    </span>
                    <Select
                      aria-label={`第 ${r.line} 行的处理方式`}
                      value={decisions[String(r.line)] ?? defaultDecision}
                      onChange={(e) => setDecisions((d) => ({ ...d, [String(r.line)]: e.target.value as DuplicateDecision }))}
                      className="h-8 w-auto! bg-surface text-xs"
                    >
                      {(Object.keys(DECISION_LABEL) as DuplicateDecision[]).map((d) => (
                        <option key={d} value={d}>
                          {DECISION_LABEL[d]}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <PreviewPager list={list} />
    </section>
  );
}
