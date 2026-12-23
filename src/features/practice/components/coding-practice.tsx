"use client";

import { clsx } from "clsx";
import { GitCompare, History, Send } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LineDiff } from "@/components/content/line-diff";
import { CaseResults, CodingWorkbench, judgeRouteOf, RunStatus, useRunStop, type CaseResult, type CodeValue, type JudgeSetup } from "@/components/code/coding-workbench";
import { runInBrowser, RunStopped, summarize } from "@/components/code/browser-runner";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { answerCode } from "@/lib/coding-case-files";
import { FUNCTION_LANGUAGES } from "@/lib/coding-function";
import { BROWSER_LANGUAGES } from "@/lib/coding-languages";
import { PRACTICE_SHARE, VERDICT_LABEL, type CodingCase } from "@/lib/coding-task";
import type { CodingKey, CodingLanguage } from "@/lib/question-types";
import { callJudge, progressText } from "@/lib/judge/client";
import { callAction } from "@/lib/result";
import { practiceCasesAction, submitCodeAction } from "../actions";
import type { CodeSubmissionView } from "../coding";
import type { RateResult, SessionItemView } from "../service";
import { noteStudy } from "@/features/rewards/signal";
import { CodeReviewPanel, CodingHints } from "@/features/ai/components/coding-help";
import type { CodingHint } from "@/features/ai/schemas";

type Submission = Omit<CodeSubmissionView, "createdAt"> & { createdAt: Date | string };

/**
 * A coding question in practice: write in any language, run the samples (or an input of one's
 * own), submit as often as needed. Each submission is judged on the first 60 % of the test cases
 * (an exam judges all of them); the case it gets stuck on opens with its input, and its expected
 * and actual output side by side. The first accepted submission schedules the next review (no
 * self-rating). Languages that cannot be judged here fall back to comparing with the reference
 * answer and rating oneself (`onSelfAssess`).
 */
export function CodingPractice({
  sessionId,
  item,
  judge,
  value,
  onChange,
  viewedAnswer,
  accepted,
  rateRequest,
  elapsedMs,
  onAccepted,
  onSelfAssess,
  onError,
  aiEnabled = false,
}: {
  sessionId: string;
  item: SessionItemView;
  judge: JudgeSetup;
  value: CodeValue;
  onChange: (v: CodeValue) => void;
  viewedAnswer: boolean;
  /** Already accepted in this session (the review is scheduled). */
  accepted: boolean;
  rateRequest: () => { requestId: string; expectedStateVersion: number };
  elapsedMs: () => number;
  onAccepted: (rated: RateResult, attempts: number) => void;
  onSelfAssess: () => void;
  onError: (message: string, retryable: boolean) => void;
  /** AI hints while stuck and a review once accepted. */
  aiEnabled?: boolean;
}) {
  const coding = item.answerKey as CodingKey;
  const samples = coding.samples ?? [];
  const caseCount = item.caseCount ?? 0;
  const route = judgeRouteOf(judge, value.language, coding);
  const auto = caseCount > 0 && !!route;
  // The reference solution in the explanation (its code stays hidden): a custom input runs it too, to compare outputs.
  const reference = answerCode(item.answerMd, coding.style === "sql" ? ["sql"] : coding.style === "function" ? FUNCTION_LANGUAGES : BROWSER_LANGUAGES.filter((l) => l !== "sql"));
  const [submissions, setSubmissions] = useState<Submission[]>(item.submissions ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  // May still be stopped: nothing is recorded before the last case ran.
  const [stoppable, setStoppable] = useState(false);
  const stopper = useRunStop();
  const router = useRouter();
  // The cases to judge on in this browser, once they were needed.
  const cases = useRef<CodingCase[] | null>(null);
  const [last, setLast] = useState<{ results: CaseResult[] | null; submission: Submission } | null>(null);
  const [hints, setHints] = useState<CodingHint[]>([]);
  const acceptedCode = submissions.find((x) => x.verdict === "AC");

  async function submit() {
    if (busy || !value.code.trim()) return;
    if (!auto) return onSelfAssess();
    let results: CaseResult[] | null = null;
    let summary: { verdict: CaseResult["verdict"]; passed: number; total: number } | undefined;
    const signal = stopper.start();
    setStoppable(true);
    try {
      if (route === "browser") {
        setBusy("正在准备用例…");
        if (!cases.current) {
          const loaded = await callAction(() => practiceCasesAction(sessionId, item.id));
          if (!loaded.ok) return onError(loaded.message, true);
          if (!loaded.data.length) return onError("测试用例已更新，请刷新页面后重新提交。", false);
          cases.current = loaded.data;
        }
        const own = cases.current;
        setBusy(value.language === "python" ? "正在准备 Python 运行环境…" : value.language === "sql" ? "正在准备 SQLite 沙箱…" : "正在评测…");
        const runs = await runInBrowser(value.language, value.code, own, {
          timeLimitMs: coding.timeLimitMs,
          comparison: coding.comparison,
          checker: coding.checker,
          style: coding.style,
          sqlOrdered: coding.sqlOrdered,
          signal,
          onProgress: (n) => setBusy(progressText({ done: Math.min(n + 1, own.length), total: own.length })),
        });
        summary = summarize(runs);
        const stuck = runs.findIndex((r) => r.verdict !== "AC");
        results = caseResults(runs.map((r) => ({ ...r, output: r.stdout })), samples, stuck < 0 ? undefined : { index: stuck, input: own[stuck].stdin, expected: own[stuck].expected });
        setStoppable(false);
        setBusy("正在记录…");
      } else setBusy("正在判题…");
      const input = {
        sessionId,
        itemId: item.id,
        language: value.language,
        code: value.code,
        viewedAnswer,
        hinted: hints.length > 0,
        ...rateRequest(),
        elapsedMs: elapsedMs(),
        ...(summary ? { result: summary } : {}),
      };
      const res: Awaited<ReturnType<typeof submitCodeAction>> =
        route === "server" ? await callJudge<Submitted>("practice-submit", input, { signal, onProgress: (p) => setBusy(progressText(p)) }) : await callAction(() => submitCodeAction(input));
      if (signal.aborted) throw new RunStopped();
      if (!res.ok) {
        // The cases may have been edited meanwhile: the next submission asks for them again.
        cases.current = null;
        return onError(res.message, res.code !== "CONFLICT");
      }
      noteStudy();
      if (res.data.cases) results = caseResults(res.data.cases, samples, res.data.stuck);
      setSubmissions((s) => [res.data.submission, ...s]);
      setLast({ results, submission: res.data.submission });
      if (res.data.rated) {
        onAccepted(res.data.rated, res.data.submission.attempt);
        if (route === "server") router.refresh();
      }
    } catch (e) {
      if (!(e instanceof RunStopped)) onError(e instanceof Error ? e.message : String(e), true);
    } finally {
      setStoppable(false);
      setBusy(null);
    }
  }

  return (
    <CodingWorkbench
      idPrefix={`p-${item.id}`}
      questionId={item.questionId}
      coding={coding}
      judge={judge}
      statusNote={caseCount === 0 ? "没有测试用例 · 提交后对照参考答案自评" : undefined}
      value={value}
      onChange={onChange}
      onSubmit={() => void submit()}
      resultsKey={submissions.length}
      reference={reference}
      stress
      actions={
        <Button variant="primary" className="max-sm:order-first max-sm:w-full" onClick={() => void submit()} loading={!!busy} disabled={!value.code.trim()}>
          {!busy && <Send className="size-4" aria-hidden="true" />}
          {auto ? (accepted ? "再次提交" : "提交") : "提交代码，查看参考"}
        </Button>
      }
    >
      {busy && <RunStatus text={busy} onStop={stoppable ? stopper.stop : undefined} />}
      {!auto && (
        <p className="rounded-xl bg-paper-2/70 px-3 py-2 text-sm text-ink-2">
          {caseCount === 0 ? "这道题还没有测试用例，" : `${LANGUAGE_LABEL[value.language]} 在这里不能自动评测，`}
          提交后对照参考答案自评掌握程度。
        </p>
      )}
      {last &&
        (last.results ? (
          <CaseResults
            title="提交结果"
            results={last.results}
            summary={<Verdict s={last.submission} />}
            style={coding.style}
            anyAnswer={(coding.style ?? "stdio") === "stdio" && coding.comparison === "checker"}
            note={item.caseTotal && item.caseTotal > caseCount ? `练习评测前 ${Math.round(PRACTICE_SHARE * 100)}% 的用例（${caseCount} / ${item.caseTotal}），考试时评测全部用例。` : undefined}
          />
        ) : (
          <div className={clsx("flex items-center justify-between rounded-2xl border px-4 py-3", last.submission.verdict === "AC" ? "border-good/30 bg-good-soft" : "border-again/30 bg-again-soft")} role="status">
            <span className="font-medium">提交结果</span>
            <Verdict s={last.submission} />
          </div>
        ))}
      {aiEnabled && auto && !accepted && !viewedAnswer && (
        <CodingHints questionId={item.questionId} code={value.code} language={value.language} hints={hints} onHint={(h) => setHints((list) => [...list, h])} />
      )}
      {aiEnabled && acceptedCode && <CodeReviewPanel key={acceptedCode.id} questionId={item.questionId} code={acceptedCode.code} language={acceptedCode.language as CodingLanguage} />}
      {submissions.length > 0 && <SubmissionHistory submissions={submissions} onLoad={(s) => onChange({ language: s.language as CodingLanguage, code: s.code })} />}
    </CodingWorkbench>
  );
}

type Submitted = Extract<Awaited<ReturnType<typeof submitCodeAction>>, { ok: true }>["data"];
type Outcome = { verdict: CaseResult["verdict"]; output?: string; logs?: string; message?: string; timeMs?: number };

/**
 * Results of a submission: every case with its verdict; the first one it fails on (where the
 * answer is stuck) opens with its input, and its expected and actual output compared. Hidden cases
 * are numbered after the samples, as in the editor, so a failing one is found there by its number.
 */
function caseResults(outcomes: Outcome[], samples: CodingCase[], hidden?: { index: number; input: string; expected: string }): CaseResult[] {
  const stuck = outcomes.findIndex((o) => o.verdict !== "AC");
  return outcomes.map((o, i) => {
    const label = i < samples.length ? `样例 ${i + 1}` : `测试用例 ${i + 1}`;
    const shown = i < samples.length ? { input: samples[i].stdin, expected: samples[i].expected } : hidden?.index === i ? { input: hidden.input, expected: hidden.expected } : null;
    return shown
      ? { label, verdict: o.verdict, ...shown, actual: o.output, logs: o.logs, message: o.message, timeMs: o.timeMs, open: i === stuck }
      : { label, verdict: o.verdict, message: o.verdict === "CE" ? o.message : undefined, timeMs: o.timeMs };
  });
}

function Verdict({ s }: { s: Pick<Submission, "verdict" | "passed" | "total"> }) {
  return (
    <span className={clsx("tabular text-sm font-semibold", s.verdict === "AC" ? "text-good" : "text-again")}>
      {VERDICT_LABEL[s.verdict]} · {s.passed} / {s.total}
    </span>
  );
}

function SubmissionHistory({ submissions, onLoad }: { submissions: Submission[]; onLoad: (s: Submission) => void }) {
  // The attempt whose changes since the one before are shown (one at a time).
  const [compare, setCompare] = useState<string | null>(null);
  return (
    <section aria-label="提交记录" className="rounded-2xl border border-line bg-surface p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-meta font-semibold tracking-wide text-ink-3">
        <History className="size-4" aria-hidden="true" />
        本次提交记录（{submissions.length}）
      </h3>
      <ol className="divide-y divide-line/70">
        {submissions.map((s) => {
          const before = submissions.find((x) => x.attempt === s.attempt - 1);
          const open = compare === s.id && before;
          return (
            <li key={s.id} className="text-sm">
              <div className="flex min-h-10 items-center gap-3">
                <span className="tabular w-6 text-ink-3">#{s.attempt}</span>
                <Verdict s={s} />
                <span className="text-xs text-ink-3">{LANGUAGE_LABEL[s.language as CodingLanguage] ?? s.language}</span>
                <span className="tabular hidden text-xs text-ink-3 sm:inline">{new Date(s.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
                <span className="ml-auto flex items-center gap-1">
                  {before && (
                    <button
                      type="button"
                      onClick={() => setCompare(open ? null : s.id)}
                      aria-expanded={!!open}
                      aria-label={`对比第 ${before.attempt} 次与第 ${s.attempt} 次提交`}
                      className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-ink-2 hover:bg-paper-2"
                    >
                      <GitCompare className="size-3.5" aria-hidden="true" />
                      与上次对比
                    </button>
                  )}
                  <button type="button" onClick={() => onLoad(s)} className="h-8 rounded-lg px-2 text-xs text-pine hover:bg-pine-soft">
                    载入代码
                  </button>
                </span>
              </div>
              {open && (
                <div className="mb-3 overflow-hidden rounded-xl border border-line bg-paper-2/40">
                  <p className="border-b border-line px-3 py-1.5 text-xs text-ink-3">
                    第 {before.attempt} 次（{VERDICT_LABEL[before.verdict]}）→ 第 {s.attempt} 次（{VERDICT_LABEL[s.verdict]}）
                    {before.language !== s.language && " · 换了语言"}
                  </p>
                  {before.code === s.code ? (
                    <p className="px-3 py-2 text-xs text-ink-3">两次提交的代码相同。</p>
                  ) : (
                    <LineDiff before={before.code} after={s.code} label={`第 ${before.attempt} 次到第 ${s.attempt} 次的代码改动`} removed="上次有、这次删掉：" added="这次新增：" />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

