"use client";

import { clsx } from "clsx";
import { Play } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { referenceCode } from "@/lib/coding-case-files";
import { BROWSER_LANGUAGES, LANGUAGE_LABEL, LANGUAGE_TEMPLATE, languagesFor } from "@/lib/coding-languages";
import { CODING_LIMITS, EXECUTE_CHUNK, programOutput, VERDICT_LABEL, type CodingStyle } from "@/lib/coding-task";
import { supportsFunctionStyle, withFunctionHarness } from "@/lib/coding-function";
import { CODING_LANGUAGES, type CodingLanguage } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { executeCasesAction } from "../actions";
import type { CaseKind, CaseRow } from "./case-manager";

export type GeneratorCode = { language: CodingLanguage; code: string };
type Runtime = "browser" | "server";
type Outcome = { row: CaseRow; ok: boolean; output: string; message?: string; label: string };

const EXEC_LABEL = { CE: VERDICT_LABEL.CE, RE: VERDICT_LABEL.RE, TLE: VERDICT_LABEL.TLE, OLE: VERDICT_LABEL.OLE, NOT_UTF8: "非文本输出" } as const;

/** Languages a reference solution can run in: the browser's, plus the judge service's. */
export const runnableLanguages = (judgeLanguages: readonly string[]) => CODING_LANGUAGES.filter((l) => BROWSER_LANGUAGES.includes(l) || judgeLanguages.includes(l));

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
  const targets = scope === "empty" && empty.length ? empty : rows;
  const set = (next: GeneratorCode) => (onCode(next), setOutcomes(null));

  const outcome = (row: CaseRow, ok: boolean, output: string, label: string, message?: string): Outcome => {
    const tooLong = ok && output.length > CODING_LIMITS.caseChars;
    return {
      row,
      ok: ok && !tooLong,
      output,
      message: tooLong ? `输出超过 ${CODING_LIMITS.caseChars} 字符` : message,
      label: tooLong ? "输出过长" : ok ? (output === row.c.expected ? "相同" : row.c.expected ? "已变化" : "新输出") : label,
    };
  };

  const runInBrowserTargets = async () => {
    const { prepareRuntime, runInBrowser } = await import("@/components/code/browser-runner");
    await prepareRuntime(current.language);
    setProgress({ done: 0, total: targets.length, loading: false });
    const runs = await runInBrowser(current.language, current.code, targets.map((r) => r.c), { timeLimitMs, style, sqlOrdered, judge: false, onProgress: (done) => setProgress({ done, total: targets.length, loading: false }) });
    // AC / WA only compare with the old output: either way the program ran.
    return runs.map((r, i) => outcome(targets[i], r.verdict === "AC" || r.verdict === "WA", r.stdout, VERDICT_LABEL[r.verdict], r.message));
  };

  const runOnServer = async () => {
    const out: Outcome[] = [];
    for (let i = 0; i < targets.length; i += EXECUTE_CHUNK) {
      const chunk = targets.slice(i, i + EXECUTE_CHUNK);
      const program = style === "function" ? withFunctionHarness(current.language, current.code, "server") : current.code;
      const res = await callAction(() => executeCasesAction({ language: current.language, code: program, stdins: chunk.map((r) => r.c.stdin), timeLimitMs, memoryLimitMb }));
      if (!res.ok) throw new Error(res.message);
      res.data.results.forEach((r, j) => {
        const shown = programOutput(r.stdout ?? "", style);
        out.push(r.verdict === "OK" && shown.returned ? outcome(chunk[j], true, shown.output, "") : outcome(chunk[j], false, "", r.verdict === "OK" ? VERDICT_LABEL.RE : EXEC_LABEL[r.verdict], r.verdict === "OK" ? "函数没有返回结果" : EXEC_LABEL[r.verdict]));
      });
      setProgress({ done: out.length, total: targets.length, loading: false });
    }
    return out;
  };

  const run = async () => {
    setFailure(null);
    setOutcomes(null);
    setProgress({ done: 0, total: targets.length, loading: runtime === "browser" && current.language === "python" });
    try {
      setOutcomes(runtime === "server" ? await runOnServer() : await runInBrowserTargets());
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  const changes = (outcomes ?? []).filter((o) => o.ok && o.output !== o.row.c.expected);
  const compileError = outcomes?.[0] && outcomes.every((o) => !o.ok) && outcomes[0].label === VERDICT_LABEL.CE ? (runtime === "server" ? "判题服务没有返回编译信息，可以在本地编译检查。" : outcomes[0].message) : null;
  const failed = (outcomes ?? []).filter((o) => !o.ok).length;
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
            写入 {changes.length || ""} 个输出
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
              className="h-8! w-36! rounded-lg! border-white/10! bg-white/6! px-2.5! text-meta! text-white/85! shadow-none! hover:bg-white/10!"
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
                    {outcomes.map((o) => (
                      <tr key={`${o.row.kind}-${o.row.index}`} className="align-top">
                        <td className="tabular px-3 py-2 font-medium">{o.row.no}</td>
                        <td className={clsx("px-2 py-2 text-meta", o.ok ? (o.label === "相同" ? "text-ink-3" : "text-good") : "text-again")}>{o.label}</td>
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
            </section>
          )
        )}
      </div>
    </Dialog>
  );
}
