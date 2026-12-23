"use client";

import { clsx } from "clsx";
import { CircleStop, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { referenceCode } from "@/lib/coding-case-files";
import { BROWSER_LANGUAGES, LANGUAGE_LABEL, LANGUAGE_TEMPLATE, languagesFor } from "@/lib/coding-languages";
import { CODING_LIMITS, maxTimeouts, nextInputs, programOutput, TIMEOUTS_USED_UP, VERDICT_LABEL, type CodingStyle } from "@/lib/coding-task";
import { supportsFunctionStyle, withFunctionHarness } from "@/lib/coding-function";
import { CODING_LANGUAGES, type CodingLanguage } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { executeCasesAction } from "../actions";
import type { CaseKind, CaseRow } from "../case-list";

export type GeneratorCode = { language: CodingLanguage; code: string };
type Runtime = "browser" | "server";
type Outcome = { row: CaseRow; ok: boolean; output: string; message?: string; label: string };

const EXEC_LABEL = { CE: VERDICT_LABEL.CE, RE: VERDICT_LABEL.RE, TLE: VERDICT_LABEL.TLE, OLE: VERDICT_LABEL.OLE, NOT_UTF8: "非文本输出" } as const;

/** Languages a reference solution can run in: the browser's, plus the judge service's. */
export const runnableLanguages = (judgeLanguages: readonly string[]) => CODING_LANGUAGES.filter((l) => BROWSER_LANGUAGES.includes(l) || judgeLanguages.includes(l));

/** Rows of the result table: a page of them, those that need a look first. */
const PAGE = 10;
const firstLine = (s: string) => s.split("\n").find((l) => l.trim()) ?? "";

/**
 * Generates expected outputs: runs a reference solution on the inputs, in the browser (the same
 * workers that judge answers) or on the judge service (any language it supports, with the question's
 * limits), and writes what it prints. Nothing is applied until confirmed, and cases where the
 * solution failed keep their output. The parent mounts it afresh for each opening.
 */
export function CaseGenerator({
  open,
  onClose,
  rows,
  code,
  onCode,
  language,
  style = "stdio",
  sqlOrdered,
  answerMd,
  timeLimitMs,
  memoryLimitMb,
  judgeLanguages,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  rows: CaseRow[];
  /** Kept by the parent so the code survives closing the dialog. */
  code: GeneratorCode | null;
  onCode: (c: GeneratorCode) => void;
  language: CodingLanguage;
  style?: CodingStyle;
  sqlOrdered?: boolean;
  answerMd: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  /** Languages the judge service runs (empty without one). */
  judgeLanguages: readonly string[];
  onApply: (updates: { kind: CaseKind; index: number; expected: string }[]) => void;
}) {
  // SQL runs only in the browser's sandbox; a function runs in the languages that can call it.
  const languages = runnableLanguages(style === "stdio" ? judgeLanguages : style === "function" ? judgeLanguages.filter(supportsFunctionStyle) : []).filter((l) => languagesFor(style, CODING_LANGUAGES).includes(l) && (style === "sql" || l !== "sql"));
  const current = code ?? referenceCode(answerMd, language, languages);
  const inBrowser = BROWSER_LANGUAGES.includes(current.language);
  const onServer = judgeLanguages.includes(current.language);
  // The judge service runs code as it is judged; the browser needs no service.
  const [chosenRuntime, setRuntime] = useState<Runtime | null>(null);
  const runtime: Runtime = onServer && (chosenRuntime === "server" || !inBrowser || chosenRuntime === null) ? "server" : "browser";
  const empty = rows.filter((r) => !r.c.expected);
  const [chosenScope, setScope] = useState<"empty" | "all" | null>(null);
  const scope = chosenScope ?? (empty.length ? "empty" : "all");
  const [progress, setProgress] = useState<{ done: number; total: number; loading: boolean } | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const targets = scope === "empty" && empty.length ? empty : rows;
  const set = (next: GeneratorCode) => (onCode(next), setOutcomes(null));

  const outcome = (row: CaseRow, ok: boolean, output: string, label: string, message?: string): Outcome => {
    const tooLong = ok && output.length > CODING_LIMITS.caseChars;
    return {
      row,
      ok: ok && !tooLong,
      output,
      message: tooLong ? `输出超过 ${CODING_LIMITS.caseChars} 字符` : message,
      label: tooLong ? "输出过长" : ok ? (output === row.c.expected ? "相同" : !row.c.expected ? "新输出" : output.trimEnd() === row.c.expected.trimEnd() ? "仅末尾空白" : "已变化") : label,
    };
  };

  const runInBrowserTargets = async (signal: AbortSignal) => {
    const { prepareRuntime, runInBrowser } = await import("@/components/code/browser-runner");
    await prepareRuntime(current.language, signal);
    setProgress({ done: 0, total: targets.length, loading: false });
    const runs = await runInBrowser(current.language, current.code, targets.map((r) => r.c), { timeLimitMs, style, sqlOrdered, judge: false, signal, onProgress: (done) => setProgress({ done, total: targets.length, loading: false }) });
    // AC / WA only compare with the old output: either way the program ran.
    return runs.map((r, i) => outcome(targets[i], r.verdict === "AC" || r.verdict === "WA", r.stdout, VERDICT_LABEL[r.verdict], r.message));
  };

  const runOnServer = async (signal: AbortSignal) => {
    const out: Outcome[] = [];
    const program = style === "function" ? withFunctionHarness(current.language, current.code, "server") : current.code;
    const stdins = targets.map((r) => r.c.stdin);
    let timeouts = 0;
    // The service answers with as many as it got to in a few seconds, and is asked again for the rest.
    while (out.length < targets.length) {
      const res = await callAction(() => executeCasesAction({ language: current.language, code: program, stdins: nextInputs(stdins, out.length), timeLimitMs, memoryLimitMb }));
      signal.throwIfAborted();
      if (!res.ok) throw new Error(res.message);
      for (const r of res.data.results) {
        const row = targets[out.length];
        const shown = programOutput(r.stdout ?? "", style);
        if (r.verdict === "TLE") timeouts++;
        out.push(r.verdict === "OK" && shown.returned ? outcome(row, true, shown.output, "") : outcome(row, false, "", r.verdict === "OK" ? VERDICT_LABEL.RE : EXEC_LABEL[r.verdict], r.verdict === "OK" ? "函数没有返回结果" : r.message || EXEC_LABEL[r.verdict]));
      }
      // The rest cannot differ, or is not worth waiting for.
      const last = out[out.length - 1];
      const stop = out[0].label === EXEC_LABEL.CE ? out[0].message : timeouts >= 3 && timeouts === out.length ? "前面的用例都超时，没有再运行这个用例" : timeouts >= maxTimeouts(timeLimitMs) ? TIMEOUTS_USED_UP : null;
      if (stop) for (const row of targets.slice(out.length)) out.push({ ...last, row, message: stop });
      setProgress({ done: out.length, total: targets.length, loading: false });
    }
    return out;
  };

  const run = async () => {
    setFailure(null);
    setOutcomes(null);
    setPage(1);
    setProgress({ done: 0, total: targets.length, loading: runtime === "browser" && current.language === "python" });
    const { signal } = (running.current = new AbortController());
    try {
      setOutcomes(runtime === "server" ? await runOnServer(signal) : await runInBrowserTargets(signal));
    } catch (e) {
      if (!signal.aborted) setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  const changes = (outcomes ?? []).filter((o) => o.ok && o.output !== o.row.c.expected);
  const compileError = outcomes?.[0] && outcomes.every((o) => !o.ok) && outcomes[0].label === VERDICT_LABEL.CE ? (outcomes[0].message === EXEC_LABEL.CE ? "判题服务没有返回编译信息，可以在本地编译检查。" : outcomes[0].message) : null;
  const failed = (outcomes ?? []).filter((o) => !o.ok).length;
  // What needs a look first: runs that failed, then outputs that would replace another.
  const rank = (o: Outcome) => (!o.ok ? 0 : ["已变化", "新输出", "仅末尾空白", "相同"].indexOf(o.label) + 1);
  const listed = [...(outcomes ?? [])].sort((a, b) => rank(a) - rank(b));
  const busy = !!progress;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title="用代码生成期望输出"
      description={
        judgeLanguages.length
          ? "运行参考解答，把它对每个输入的输出写成期望输出。可以在判题服务上运行（使用题目的时间和内存限制），JavaScript、TypeScript 和 Python 也可以在浏览器中运行。"
          : "在你的浏览器中运行参考解答，把它对每个输入的输出写成期望输出。支持 JavaScript、TypeScript 和 Python；配置判题服务后可使用 Java、C++ 等其他语言，也可以在本地运行后导入 .out 文件。"
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" disabled={!changes.length || busy} onClick={() => onApply(changes.map((o) => ({ kind: o.row.kind, index: o.row.index, expected: o.output })))}>
            {changes.length ? `写入 ${changes.length} 个输出` : "写入输出"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg shadow-soft">
          <div className="flex flex-wrap items-center gap-2 border-b border-white/8 px-2 py-1.5">
            <Select
              aria-label="参考解答语言"
              value={current.language}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value as CodingLanguage;
                const fromAnswer = referenceCode(answerMd, next, [next]);
                set({ language: next, code: fromAnswer.language === next ? fromAnswer.code : LANGUAGE_TEMPLATE[next] });
              }}
              className="zl-field-code h-8! w-36! rounded-lg! px-2.5! text-meta!"
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_LABEL[l]}
                </option>
              ))}
            </Select>
            <span className="min-w-0 flex-1 truncate text-xs text-white/45">参考解答 · 从标准输入读取，向标准输出打印</span>
          </div>
          <CodeEditor id="generator-code" ariaLabel="参考解答代码" value={current.code} onChange={(c) => set({ ...current, code: c })} language={current.language} readOnly={busy} onSubmit={() => void run()} className="max-h-[40vh] min-h-48 overflow-auto" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {empty.length > 0 && empty.length < rows.length && (
            <Segmented
              aria-label="生成范围"
              size="sm"
              value={scope}
              onChange={(v) => (setScope(v), setOutcomes(null))}
              options={[
                { value: "empty", label: `缺少输出的 ${empty.length} 个` },
                { value: "all", label: `全部 ${rows.length} 个` },
              ]}
            />
          )}
          {inBrowser && onServer && (
            <Segmented
              aria-label="运行环境"
              size="sm"
              value={runtime}
              onChange={(v) => (setRuntime(v), setOutcomes(null))}
              options={[
                { value: "server", label: "判题服务" },
                { value: "browser", label: "浏览器" },
              ]}
            />
          )}
          <Button variant="secondary" size="sm" loading={busy} disabled={!current.code.trim()} onClick={() => void run()}>
            {!busy && <Play className="size-4" aria-hidden="true" />}
            运行 {targets.length} 个用例
          </Button>
          {progress && (
            <span className="tabular text-sm text-ink-3" role="status">
              {progress.loading ? "正在加载 Python 运行环境（首次约 12 MB）…" : `${runtime === "server" ? "判题服务运行中" : "运行中"} ${progress.done} / ${progress.total}`}
            </span>
          )}
          {progress && (
            <Button variant="ghost" size="sm" onClick={() => running.current?.abort()}>
              <CircleStop className="size-4" aria-hidden="true" />
              停止
            </Button>
          )}
        </div>

        {failure && (
          <Alert tone="error" title="无法运行">
            {failure}
          </Alert>
        )}
        {compileError ? (
          <Alert tone="error" title="编译错误">
            <pre className="mt-1 font-mono text-xs whitespace-pre-wrap">{compileError}</pre>
          </Alert>
        ) : (
          outcomes && (
            <section aria-label="生成结果" className="space-y-2">
              <p className="text-sm text-ink-2" role="status">
                {changes.length ? `${changes.length} 个用例的期望输出将被写入` : "没有需要写入的输出"}
                {failed > 0 && `，${failed} 个运行失败（保持原样）`}。
              </p>
              <div className="overflow-hidden rounded-2xl border border-line">
                <table className="w-full table-fixed text-sm">
                  <thead className="bg-surface-2 text-left text-xs text-ink-3">
                    <tr>
                      <th scope="col" className="w-12 px-3 py-2 font-medium">#</th>
                      <th scope="col" className="w-24 px-2 py-2 font-medium">结果</th>
                      <th scope="col" className="px-2 py-2 font-medium">输出</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {listed.slice((page - 1) * PAGE, page * PAGE).map((o) => (
                      <tr key={`${o.row.kind}-${o.row.index}`} className="align-top">
                        <td className="tabular px-3 py-2 font-medium">{o.row.no}</td>
                        <td className={clsx("px-2 py-2 text-meta", o.ok ? (o.label === "相同" || o.label === "仅末尾空白" ? "text-ink-3" : "text-good") : "text-again")}>{o.label}</td>
                        <td className="min-w-0 px-2 py-2">
                          <code className="block truncate font-mono text-meta" title={o.ok ? o.output : o.message}>
                            {o.ok ? firstLine(o.output) || <span className="text-ink-3">（空）</span> : <span className="font-sans text-again">{o.message}</span>}
                          </code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {listed.length > PAGE && <Pagination page={page} total={listed.length} pageSize={PAGE} pageSizeOptions={[]} unit="个" onChange={setPage} />}
            </section>
          )
        )}
      </div>
    </Dialog>
  );
}
