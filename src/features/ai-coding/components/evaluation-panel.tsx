"use client";

import { useEffect, useRef, useState } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import type { publicReport } from "../service";

type Report = ReturnType<typeof publicReport>;
const labels: Record<Report["status"], string> = { queued: "排队中", running: "评测中", completed: "评测完成", infra_failed: "评测服务中断", cancelled: "已取消" };
const verdictLabels: Record<string, string> = { AC: "全部通过", WA: "输出不符合要求", CE: "编译失败", RE: "运行失败", TLE: "运行超时", OLE: "输出超限" };
const percent = (v: number | null) => v === null ? "—" : `${Math.round(v * 100)}%`;
export function EvaluationPanel({ questionId, initial, model, readyError }: { questionId: string; initial: Report[]; model: string | null; readyError: string | null }) {
  const [mode, setMode] = useState<"prompt" | "artifact">("prompt");
  const [contents, setContents] = useState({ prompt: "", artifact: "" });
  const content = contents[mode];
  const [trials, setTrials] = useState(3);
  const [reports, setReports] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const active = reports.some((r) => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let pending = false;
    const timer = setInterval(async () => {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(`/api/ai-coding/submissions?questionId=${questionId}`, { cache: "no-store" });
        const result = await response.json();
        if (!stopped && response.ok) { setReports(result.data); setProgressError(null); }
        else if (!stopped) setProgressError(result.message ?? "无法刷新进度，请重新登录或稍后刷新");
      } catch { if (!stopped) setProgressError("网络暂时不可用，后台评测仍可继续；联网后恢复进度"); }
      finally { pending = false; }
    }, 2000);
    return () => { stopped = true; clearInterval(timer); };
  }, [active, questionId]);
  async function submit() {
    setBusy(true); setError(null);
    const payload = JSON.stringify({ questionId, mode, content, trials: mode === "artifact" ? 1 : trials });
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/ai-coding/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...JSON.parse(payload), requestId: request.current.id }) });
      const result = await response.json();
      if (!response.ok) { setError(result.message ?? "提交失败"); return; }
      setReports((old) => [result.data, ...old.filter((r) => r.id !== result.data.id)].slice(0, 20));
      request.current = null;
    } catch { setError("提交结果暂时无法确认，请保留内容重试；同一请求不会重复预占额度"); }
    finally { setBusy(false); }
  }
  async function cancel(id: string) {
    try {
      const response = await fetch(`/api/ai-coding/submissions/${id}`, { method: "DELETE" });
      const result = await response.json();
      if (response.ok) setReports((old) => old.map((r) => r.id === id ? result.data : r));
      else setError(result.message ?? "取消失败，请重试");
    } catch { setError("网络暂时不可用，取消尚未确认"); }
  }
  return <div className="space-y-8">
    <section className="space-y-5" aria-label="提交 AI 编程评测">
      {readyError && <Alert tone="warning">{readyError}</Alert>}
      <Field label="提交方式" htmlFor="ac-mode"><Select id="ac-mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
        <option value="prompt">提示词：由平台 AI 生成代码</option><option value="artifact">源码：直接验证已有作品</option>
      </Select></Field>
      <p className="text-sm leading-relaxed text-ink-3">{mode === "prompt" ? `固定模型：${model ?? "尚未配置"}。模型只会收到你的提示词、语言和初始代码；请自行说明完整需求，平台不会额外提供题面或答案。` : "提交完整的单文件程序。此模式评测作品功能，不代表提示词的稳定成功率。"}</p>
      <Field label={mode === "prompt" ? "你的提示词" : "完整源码"} htmlFor="ac-content" required>
        <Textarea id="ac-content" value={content} onChange={(e) => setContents((old) => ({ ...old, [mode]: e.target.value }))} maxLength={mode === "prompt" ? 12000 : 100000} rows={12} spellCheck={false} className={mode === "artifact" ? "font-mono text-sm" : ""} />
      </Field>
      {mode === "prompt" && <Field label="独立生成次数" htmlFor="ac-trials" hint="每次使用新会话；每次生成预占一次 AI 额度，失败或取消后不自动退还。">
        <Select id="ac-trials" value={trials} onChange={(e) => setTrials(Number(e.target.value))}>{[1, 3, 5].map((n) => <option key={n} value={n}>{n} 次</option>)}</Select>
      </Field>}
      {mode === "prompt" && <p className="text-xs leading-relaxed text-ink-3">提交后，提示词和初始代码会发送给管理员配置的模型服务。每次最多生成 8192 个输出 token；本次最多 {trials * 8192} 个输出 token。</p>}
      {error && <Alert tone="error">{error}</Alert>}
      <Button variant="primary" loading={busy} disabled={!!readyError || !content.trim() || (mode === "prompt" && !model)} onClick={() => void submit()}>提交评测</Button>
    </section>
    <section className="space-y-4" aria-label="评测记录">
      <h2 className="text-lg font-semibold">评测记录</h2>
      {progressError && <Alert tone="warning">{progressError}</Alert>}
      {!reports.length && <p className="text-sm text-ink-3">提交后会在这里显示后台进度、每次生成的源码和测试结果。</p>}
      {reports.map((report) => <article key={report.id} className="rounded-xl border border-line p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-medium" aria-live="polite">{labels[report.status]} · {report.mode === "prompt" ? "提示词" : "源码"} · {report.validTrials}/{report.plannedTrials} 次</h3>
          {(report.status === "queued" || report.status === "running") && <Button variant="ghost" size="sm" onClick={() => void cancel(report.id)}>取消评测</Button>}
        </div>
        <p className="mt-2 break-words text-xs text-ink-3">{report.model ?? "直接提交源码"} · 题目版本 {report.questionVersion} · {report.status === "completed" ? "最终结果" : "当前记录，尚非完整评测结果"}</p>
        {report.status === "queued" && <p className="mt-2 text-xs text-ink-3">等待后台 worker；长时间未开始时，请检查评测 worker 是否启动。</p>}
        {report.error && <p className="mt-3 text-sm text-again" role="status">{report.error}</p>}
        <dl className="my-4 grid grid-cols-2 gap-4"><div><dt className="text-xs text-ink-3">平均测试通过率</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{percent(report.meanCasePassRate)}</dd></div>
          <div><dt className="text-xs text-ink-3">{report.mode === "prompt" ? "完整任务完成率" : "作品是否全部通过"}</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{percent(report.fullySolvedRate)}</dd></div></dl>
        <p className="mb-3 text-xs text-ink-3">{report.mode === "prompt" ? "少量试验仅反映本次样本，不保证未来成功概率。" : "单份作品不衡量生成稳定性。"} 已记录试验 token：输入 {report.inputTokens} / 输出 {report.outputTokens}。</p>
        {report.trials.map((trial) => <Disclosure key={trial.index} className="border-t border-line py-2" summaryClassName="text-sm" summary={<>第 {trial.index} 次：{trial.passed}/{trial.total} 用例通过{trial.outcome === "invalid_artifact" ? " · 未生成有效源码" : ""}{trial.source === "local" ? " · 本地判题" : ""}</>}>
          {trial.verdict && <p className="mt-2 text-xs text-ink-3">{verdictLabels[trial.verdict] ?? "判题已完成"}</p>}
          <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-paper-2 p-3 text-xs"><code>{trial.code || "没有有效源码"}</code></pre></Disclosure>)}
      </article>)}
    </section>
  </div>;
}
