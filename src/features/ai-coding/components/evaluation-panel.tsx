"use client";

import { clsx } from "clsx";
import { Check, CheckCircle2, CircleDashed, CircleStop, CircleX, Copy, Send } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { useOptionalUser } from "@/components/shell/user-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, Select, Textarea } from "@/components/ui/field";
import { LANGUAGE_LABEL, starterFor } from "@/lib/coding-languages";
import { VERDICT_LABEL, type Verdict } from "@/lib/coding-task";
import { formatDateTime } from "@/lib/time";
import { draftKey, readDraft, writeDraft } from "@/lib/drafts";
import type { CodingKey, CodingLanguage } from "@/lib/question-types";
import type { publicReport } from "../service";

type Report = ReturnType<typeof publicReport>;
type Mode = "prompt" | "artifact";
const LIMIT = { prompt: 12000, artifact: 100000 } as const;
const STATUS: Record<Report["status"], { label: string; tone: string }> = {
  queued: { label: "排队中", tone: "bg-paper-2 text-ink-2" },
  running: { label: "评测中", tone: "bg-pine-soft text-pine" },
  completed: { label: "评测完成", tone: "bg-good-soft text-good" },
  infra_failed: { label: "评测服务中断", tone: "bg-again-soft text-again" },
  cancelled: { label: "已取消", tone: "bg-paper-2 text-ink-3" },
};
const percent = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const isActive = (r: Report) => r.status === "queued" || r.status === "running";
const noStore = () => () => {};

/**
 * AI 编程评测: hand in a prompt (the site's model writes the code, several independent times) or a
 * finished program; the worker judges it on every test case. What is being written is kept on
 * this device until it is submitted.
 */
export function EvaluationPanel({ questionId, coding, initial, model, timezone, readyError, judgeNote }: { questionId: string; coding: Pick<CodingKey, "language" | "starter" | "style">; initial: Report[]; model: string | null; timezone: string; readyError: string | null; judgeNote?: string | null }) {
  const user = useOptionalUser();
  const language = coding.language as CodingLanguage;
  const key = (m: Mode) => draftKey(user?.id ?? "", `ai-coding:${questionId}:${m}`);
  const [mode, setMode] = useState<Mode>("prompt");
  // Drafts are read once the page is in the browser.
  const inBrowser = useSyncExternalStore(noStore, () => true, () => false);
  const [written, setWritten] = useState<Partial<Record<Mode, string>>>({});
  const kept = (m: Mode) => (inBrowser && user ? readDraft<string>(key(m))?.value : undefined);
  const content = written[mode] ?? kept(mode) ?? (mode === "artifact" ? starterFor(language, coding) : "");
  const [trials, setTrials] = useState(3);
  const [reports, setReports] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const active = reports.some(isActive);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(`/api/ai-coding/submissions?questionId=${questionId}`, { cache: "no-store" });
        const result = await response.json();
        if (stopped) return;
        if (response.ok) {
          setReports(result.data);
          setProgressError(null);
        } else setProgressError(result.message ?? "无法刷新进度，请重新登录或稍后刷新");
      } catch {
        if (!stopped) setProgressError("网络暂时不可用，后台评测仍可继续；联网后恢复进度");
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(() => void refresh(), 2000);
    const shown = () => void refresh();
    document.addEventListener("visibilitychange", shown);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [active, questionId]);

  function write(text: string) {
    setWritten((old) => ({ ...old, [mode]: text }));
    if (user) writeDraft(key(mode), text);
  }

  async function submit() {
    if (busy || !!readyError || !content.trim() || (mode === "prompt" && !model)) return;
    setBusy(true);
    setError(null);
    const payload = JSON.stringify({ questionId, mode, content, trials: mode === "artifact" ? 1 : trials });
    // The same request again (after a lost answer) keeps its id, so it is never queued twice.
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/ai-coding/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...JSON.parse(payload), requestId: request.current.id }) });
      const result = await response.json();
      if (!response.ok) return setError(result.message ?? "提交失败");
      setReports((old) => [result.data, ...old.filter((r) => r.id !== result.data.id)].slice(0, 20));
      request.current = null;
    } catch {
      setError("提交结果暂时无法确认，请保留内容重试；同一请求不会重复预占额度");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    try {
      const response = await fetch(`/api/ai-coding/submissions/${id}`, { method: "DELETE" });
      const result = await response.json();
      if (response.ok) setReports((old) => old.map((r) => (r.id === id ? result.data : r)));
      else setError(result.message ?? "取消失败，请重试");
    } catch {
      setError("网络暂时不可用，取消尚未确认");
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-5" aria-label="提交 AI 编程评测">
        {readyError ? <Alert tone="warning">{readyError}</Alert> : judgeNote ? <Alert tone="warning">{judgeNote}</Alert> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="提交方式" htmlFor="ac-mode">
            <Select id="ac-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="prompt">提示词：由平台 AI 生成代码</option>
              <option value="artifact">源码：直接验证已有作品</option>
            </Select>
          </Field>
          {mode === "prompt" && (
            <Field label="独立生成次数" htmlFor="ac-trials">
              <Select id="ac-trials" value={trials} onChange={(e) => setTrials(Number(e.target.value))}>
                {[1, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} 次
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <p className="text-sm leading-relaxed text-ink-3">
          {mode === "prompt"
            ? `固定模型：${model ?? "尚未配置"}。模型只会收到你的提示词、语言（${LANGUAGE_LABEL[language] ?? language}）和初始代码；请自行说明完整需求，平台不会额外提供题面或答案。`
            : coding.style === "function"
              ? "只提交函数或类，写法与练习时相同。此模式评测作品功能，不代表提示词的稳定成功率。"
              : "提交完整的单文件程序。此模式评测作品功能，不代表提示词的稳定成功率。"}
        </p>
        <Field label={mode === "prompt" ? "你的提示词" : "完整源码"} htmlFor="ac-content" required>
          {mode === "prompt" ? (
            <Textarea
              id="ac-content"
              value={content}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) void submit();
              }}
              maxLength={LIMIT.prompt}
              rows={10}
              spellCheck={false}
              placeholder="说清楚要做什么、输入和输出（或函数名、参数与返回值）的格式、边界情况和性能要求。"
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg shadow-soft">
              <CodeEditor id="ac-content" key={inBrowser ? "kept" : "first"} value={content} onChange={write} language={language} ariaLabel="完整源码" onSubmit={() => void submit()} className="max-h-[60vh] min-h-64 overflow-auto" />
            </div>
          )}
        </Field>
        {mode === "prompt" && (
          <p className="text-xs leading-relaxed text-ink-3">
            每次生成使用新会话，预占一次 AI 额度，失败或取消后不自动退还；最多生成 8192 个输出 token，本次最多 {trials * 8192} 个。提示词和初始代码会发送给管理员配置的模型服务。
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant="primary" loading={busy} disabled={!!readyError || !content.trim() || content.length > LIMIT[mode] || (mode === "prompt" && !model)} onClick={() => void submit()}>
            {!busy && <Send className="size-4" aria-hidden="true" />}
            提交评测
          </Button>
          {mode === "artifact" && (
            <span className={clsx("tabular text-xs", content.length > LIMIT.artifact ? "text-again" : "text-ink-3")}>
              {content.length} / {LIMIT.artifact}
            </span>
          )}
          <span className="ml-auto hidden text-xs text-ink-3 sm:inline">Ctrl / ⌘ + Enter 提交</span>
        </div>
      </section>
      <section className="space-y-4" aria-label="评测记录">
        <h2 className="text-lg font-semibold">评测记录</h2>
        {progressError && <Alert tone="warning">{progressError}</Alert>}
        {!reports.length && <p className="text-sm text-ink-3">提交后会在这里显示后台进度、每次生成的源码和测试结果。</p>}
        {reports.map((report) => (
          <ReportCard key={report.id} report={report} timezone={timezone} onCancel={() => void cancel(report.id)} />
        ))}
      </section>
    </div>
  );
}

function ReportCard({ report, timezone, onCancel }: { report: Report; timezone: string; onCancel: () => void }) {
  const prompt = report.mode === "prompt";
  const status = STATUS[report.status];
  return (
    <article className="rounded-2xl border border-line bg-surface p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium" aria-live="polite">
          <span className={clsx("rounded-full px-2.5 py-0.5 text-meta", status.tone)}>{status.label}</span>
          <span className="sr-only"> · </span>
          <span>{prompt ? "提示词" : "源码"}</span>
          <span className="tabular text-sm font-normal text-ink-3">
            {report.validTrials}/{report.plannedTrials} 次
          </span>
        </h3>
        {isActive(report) && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            <CircleStop className="size-4" aria-hidden="true" />
            取消评测
          </Button>
        )}
      </div>
      {isActive(report) && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-label="评测进度" aria-valuemin={0} aria-valuemax={report.plannedTrials} aria-valuenow={report.validTrials}>
          <div className="h-full rounded-full bg-pine transition-[width] duration-500" style={{ width: `${Math.max(4, (report.validTrials / report.plannedTrials) * 100)}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs break-words text-ink-3">
        {formatDateTime(report.createdAt, timezone)} · {report.model ?? "直接提交源码"} · 题目版本 {report.questionVersion} ·{" "}
        {report.status === "completed" ? "最终结果" : "当前记录，尚非完整评测结果"}
      </p>
      {report.status === "queued" && <p className="mt-2 text-xs text-ink-3">等待后台 worker；长时间未开始时，请检查评测 worker 是否启动。</p>}
      {report.error && (
        <p className="mt-3 rounded-xl bg-again-soft px-3 py-2 text-sm text-again" role="status">
          {report.error}
        </p>
      )}
      {report.validTrials > 0 && (
        <>
          <dl className="my-4 grid grid-cols-2 gap-4">
            <div>
              <dt className="text-xs text-ink-3">平均测试通过率</dt>
              <dd className="tabular mt-1 text-xl font-semibold">{percent(report.meanCasePassRate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">{prompt ? "完整任务完成率" : "作品是否全部通过"}</dt>
              <dd className="tabular mt-1 text-xl font-semibold">{prompt ? percent(report.fullySolvedRate) : report.fullySolvedRate === 1 ? "是" : "否"}</dd>
            </div>
          </dl>
          <p className="mb-3 text-xs leading-relaxed text-ink-3">
            {prompt ? `少量试验仅反映本次样本，不保证未来成功概率。已记录试验 token：输入 ${report.inputTokens} / 输出 ${report.outputTokens}。` : "单份作品不衡量生成稳定性。"}
          </p>
        </>
      )}
      {prompt && (
        <Disclosure className="border-t border-line" summaryClassName="min-h-11 text-sm" summary="这次提交的提示词">
          <p className="mb-3 max-h-60 overflow-auto rounded-lg bg-surface-2 p-3 text-sm break-words whitespace-pre-wrap text-ink-2">{report.content}</p>
        </Disclosure>
      )}
      {report.trials.map((trial) => {
        const solved = trial.outcome === "judged" && trial.passed === trial.total;
        const Icon = solved ? CheckCircle2 : trial.passed > 0 ? CircleDashed : CircleX;
        return (
          <Disclosure
            key={trial.index}
            className="border-t border-line"
            summaryClassName="min-h-11 text-sm"
            summary={
              <span className="flex min-w-0 items-center gap-2">
                <Icon className={clsx("size-4 shrink-0", solved ? "text-good" : "text-again")} aria-hidden="true" />
                <span>
                  第 {trial.index} 次：{trial.passed}/{trial.total} 用例通过
                  {trial.outcome === "invalid_artifact" ? " · 未生成有效源码" : ""}
                  {trial.source === "local" ? " · 本地判题" : ""}
                </span>
              </span>
            }
          >
            <div className="space-y-2 pb-3">
              {trial.verdict && <p className="text-xs text-ink-3">首个未通过的结果：{trial.verdict === "AC" ? "无，全部通过" : (VERDICT_LABEL[trial.verdict as Verdict] ?? trial.verdict)}</p>}
              {trial.message && <pre className="max-h-48 overflow-auto rounded-lg bg-again-soft p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-again">{trial.message}</pre>}
              {trial.code ? <SourceCode code={trial.code} language={report.language as CodingLanguage} /> : <p className="text-sm text-ink-3">没有有效源码</p>}
            </div>
          </Disclosure>
        );
      })}
    </article>
  );
}

/** Generated source: highlighted, read-only, with a button to copy it. */
function SourceCode({ code, language }: { code: string; language: CodingLanguage }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the code can still be selected */
    }
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line-strong bg-code-bg">
      <div className="flex items-center justify-between border-b border-white/8 py-1 pr-1 pl-3 text-xs text-white/55">
        <span>{LANGUAGE_LABEL[language] ?? language}</span>
        <button type="button" onClick={() => void copy()} className="zl-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/8 hover:text-white/85">
          {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          {copied ? "已复制" : "复制源码"}
        </button>
      </div>
      <CodeEditor value={code} onChange={() => {}} language={language} readOnly ariaLabel="生成的源码" className="min-h-0! max-h-96 overflow-auto" />
    </div>
  );
}
