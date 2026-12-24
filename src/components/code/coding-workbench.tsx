"use client";

import { clsx } from "clsx";
import { CheckCircle2, CircleAlert, CircleStop, Play, RotateCcw, SquareTerminal, Swords, XCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Textarea } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { useConfirm } from "@/components/ui/confirm";
import { useOptionalUser } from "@/components/shell/user-context";
import { BROWSER_LANGUAGES, judgeRoute, LANGUAGE_LABEL, languagesFor, SERVER_LANGUAGES, starterFor, type JudgeMode } from "@/lib/coding-languages";
import { outputMatches, VERDICT_LABEL, type CodingCase, type Verdict } from "@/lib/coding-task";
import { draftKey, readDraft, writeDraft } from "@/lib/drafts";
import { CODING_LANGUAGES, type CodingKey, type CodingLanguage } from "@/lib/question-types";
import { GENERATOR_LANGUAGES, generatorTemplate } from "@/lib/random-tests";
import { callAction } from "@/lib/result";
import { callJudge, progressText } from "@/lib/judge/client";
import { runtimeFor } from "@/features/questions/run-programs";
import { runCustomCodeAction, type runCodeAction } from "@/features/practice/actions";
import { CodeEditor } from "./code-editor";
import { runInBrowser, RunStopped } from "./browser-runner";
import { StressTest, type StressProgram } from "./stress-test";
import { useRunStop } from "./use-run-stop";
import { CASE_LABELS, CaseResults, Output, OutputCompare, type CaseResult } from "./case-results";

export { CaseResults, useRunStop, type CaseResult };
export type CodeValue = { code: string; language: CodingLanguage };
export type JudgeSetup = { mode: JudgeMode; languages?: string[] };
type CodingSetup = Pick<CodingKey, "language" | "starter"> & Partial<CodingKey>;

/** What a run is doing, with a way to stop it (runs in the browser). */
export function RunStatus({ text, onStop }: { text: string; onStop?: () => void }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-2">
      <p className="text-sm text-ink-3" role="status">
        {text}
      </p>
      {onStop && (
        <Button variant="ghost" size="sm" onClick={onStop}>
          <CircleStop className="size-4" aria-hidden="true" />
          停止
        </Button>
      )}
    </div>
  );
}

const isLanguage = (l: unknown): l is CodingLanguage => (CODING_LANGUAGES as readonly unknown[]).includes(l);

/** Where answers in this language to this question are judged (null: self-assessed). */
export function judgeRouteOf(judge: JudgeSetup | undefined, language: string, coding?: Pick<CodingKey, "style"> | null): JudgeMode | null {
  return judge ? judgeRoute(judge.mode, language, judge.languages, coding?.style) : null;
}

/** Whether answers in this language are judged automatically under this setup. */
export function judgeable(judge: JudgeSetup | undefined, language: string, coding?: Pick<CodingKey, "style"> | null) {
  return judgeRouteOf(judge, language, coding) !== null;
}

/** Where the code of a question in one language is kept on this device between visits. */
export const codeDraftKey = (userId: string, questionId: string, language: string) => draftKey(userId, `code:${questionId}:${language}`);

/** The answer to start with: the code last written here for this question, or its starter. */
export function initialCode(userId: string | null, questionId: string, coding: Pick<CodingKey, "language" | "starter" | "style">, language: CodingLanguage = coding.language): CodeValue {
  const saved = userId ? readDraft<string>(codeDraftKey(userId, questionId, language))?.value : undefined;
  return { language, code: saved ?? starterFor(language, coding) };
}

/**
 * Editor for a coding answer: the learner picks the language (the question's language is only
 * the default), and each language keeps its own code on this device. With `judge`, public
 * samples can be run any number of times (a failed one shows where its output differs), and the
 * answer can be run on an input of the learner's own; `actions` adds more buttons (e.g. submit).
 */
export function CodingWorkbench({
  idPrefix,
  questionId,
  coding,
  judge,
  statusNote,
  value,
  onChange,
  readOnly = false,
  onSubmit,
  actions,
  resultsKey,
  reference,
  stress = false,
  children,
}: {
  idPrefix: string;
  questionId: string;
  coding: CodingSetup;
  judge?: JudgeSetup;
  /** Said in place of how the code is judged (e.g. there is nothing to judge it against). */
  statusNote?: string;
  value: CodeValue;
  onChange: (v: CodeValue) => void;
  readOnly?: boolean;
  /** Ctrl/⌘ + Enter in the editor. */
  onSubmit?: () => void;
  actions?: ReactNode;
  /** Changes when newer results are shown below (e.g. a submission); clears the sample run. */
  resultsKey?: number;
  /** A reference solution (practice): custom input runs it too, to compare with. */
  reference?: CodeValue | null;
  /** Offers 对拍: random inputs, compared with a program known to be right. */
  stress?: boolean;
  children?: ReactNode;
}) {
  const user = useOptionalUser();
  const confirm = useConfirm();
  const [runs, setRuns] = useState<CaseResult[] | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  // The panel open below the buttons; an input found by 对拍 is handed to 自定义输入 (`seq` starts it afresh).
  const [panel, setPanel] = useState<"custom" | "stress" | null>(null);
  const [handed, setHanded] = useState<{ input: string; seq: number } | null>(null);
  const custom = panel === "custom";
  const run = useRunStop();
  const [seenKey, setSeenKey] = useState(resultsKey);
  if (seenKey !== resultsKey) {
    setSeenKey(resultsKey);
    setRuns(null);
    setRunError(null);
  }
  const samples = coding.samples ?? [];
  const style = coding.style ?? "stdio";
  const route = judgeRouteOf(judge, value.language, coding);
  const canRun = !readOnly && samples.length > 0 && !!route;
  const canCustom = !readOnly && !!route && coding.comparison !== "checker";
  const canStress = stress && !readOnly && !!route;
  const languages = languagesFor(style, CODING_LANGUAGES);

  function change(code: string) {
    if (user) writeDraft(codeDraftKey(user.id, questionId, value.language), code);
    onChange({ ...value, code });
  }

  function switchLanguage(next: string) {
    if (!isLanguage(next) || next === value.language) return;
    setRuns(null);
    setRunError(null);
    onChange(initialCode(user?.id ?? null, questionId, coding, next));
  }

  async function reset() {
    const ok = await confirm({ title: "恢复为初始代码？", description: `当前 ${LANGUAGE_LABEL[value.language]} 代码会被替换。`, confirmText: "恢复", tone: "danger" });
    if (ok) change(starterFor(value.language, coding));
  }

  async function runSamples() {
    if (!canRun || running) return;
    setRunError(null);
    setRuns(null);
    try {
      if (route === "server") {
        setRunning("正在判题…");
        const signal = run.start();
        const res = await callJudge<Extract<Awaited<ReturnType<typeof runCodeAction>>, { ok: true }>["data"]>("practice-run", { questionId, language: value.language, code: value.code, scope: "samples" }, { signal, onProgress: (p) => setRunning(progressText(p, "运行")) });
        if (signal.aborted) return;
        if (!res.ok) return setRunError(res.message);
        setRuns(res.data.map((r, i) => ({ label: `样例 ${i + 1}`, verdict: r.verdict, input: samples[i].stdin, expected: samples[i].expected, actual: r.output, logs: r.logs, message: r.message, timeMs: r.timeMs })));
      } else {
        setRunning(value.language === "python" ? "正在准备 Python 运行环境…" : value.language === "sql" ? "正在准备 SQLite 沙箱…" : "正在运行…");
        const results = await runInBrowser(value.language, value.code, samples, {
          timeLimitMs: coding.timeLimitMs,
          comparison: coding.comparison,
          checker: coding.checker,
          style,
          sqlOrdered: coding.sqlOrdered,
          signal: run.start(),
          onProgress: (n) => setRunning(progressText({ done: Math.min(n + 1, samples.length), total: samples.length }, "运行")),
        });
        setRuns(results.map((r, i) => sampleResult(samples[i], i, r)));
      }
    } catch (e) {
      if (!(e instanceof RunStopped)) setRunError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(null);
    }
  }

  const status = statusNote
    ? statusNote
    : !judge
    ? null
    : route
      ? route === "server"
        ? "判题服务评测"
        : value.language === "sql"
          ? "在浏览器的 SQLite 沙箱中评测（与网站数据库隔离）"
          : "在浏览器中评测"
      : judge.mode === "browser"
        ? `${LANGUAGE_LABEL[value.language]} 需要判题服务才能自动评测；可改用 ${BROWSER_LANGUAGES.filter((l) => l !== "sql").map((l) => LANGUAGE_LABEL[l]).join(" / ")}`
        : `判题服务不支持 ${LANGUAGE_LABEL[value.language]}`;

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg shadow-soft">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/8 px-2 py-1.5">
          <Select
            id={`${idPrefix}-lang`}
            aria-label="编程语言"
            value={value.language}
            onChange={(e) => switchLanguage(e.target.value)}
            disabled={readOnly}
            className="zl-field-code h-8! w-36! rounded-lg! px-2.5! text-meta!"
          >
            {languages.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_LABEL[l]}
              </option>
            ))}
          </Select>
          {status && (
            <Tooltip content={status} describes={false}>
              <span className={clsx("min-w-0 flex-1 truncate text-xs", route ? "text-white/45" : "text-amber-200/80")}>{status}</span>
            </Tooltip>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={() => void reset()}
              className="zl-press ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-white/55 hover:bg-white/8 hover:text-white/85"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              重置
            </button>
          )}
        </div>
        <CodeEditor
          id={`${idPrefix}-code`}
          value={value.code}
          onChange={change}
          language={value.language}
          readOnly={readOnly}
          onSubmit={onSubmit}
          placeholder={value.language === "sql" ? "-- 在这里写 SQL 查询" : "// 在这里写代码"}
          className="max-h-[70vh] min-h-72 overflow-auto"
        />
      </div>

      {!readOnly && (canRun || canCustom || actions) && (
        <div className="flex flex-wrap items-center gap-2">
          {canRun && (
            <Button variant="secondary" className="max-sm:flex-1" onClick={() => void runSamples()} loading={!!running} disabled={!value.code.trim()}>
              {!running && <Play className="size-4" aria-hidden="true" />}
              运行样例
            </Button>
          )}
          {canCustom && (
            <Button variant={custom ? "secondary" : "ghost"} className="max-sm:flex-1" onClick={() => setPanel(custom ? null : "custom")} aria-expanded={custom}>
              <SquareTerminal className="size-4" aria-hidden="true" />
              自定义输入
            </Button>
          )}
          {canStress && (
            <Button variant={panel === "stress" ? "secondary" : "ghost"} className="max-sm:flex-1" onClick={() => setPanel(panel === "stress" ? null : "stress")} aria-expanded={panel === "stress"}>
              <Swords className="size-4" aria-hidden="true" />
              对拍
            </Button>
          )}
          {actions}
          {onSubmit && <span className="ml-auto hidden text-xs text-ink-3 sm:inline">Ctrl / ⌘ + Enter 提交</span>}
        </div>
      )}

      {running && <RunStatus text={running} onStop={run.stop} />}
      {runError && (
        <p className="flex items-start gap-2 rounded-xl bg-again-soft px-3 py-2 text-sm text-again" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {runError}
        </p>
      )}
      {runs && <CaseResults title="样例运行结果" results={runs} style={style} anyAnswer={style === "stdio" && coding.comparison === "checker"} />}
      {custom && canCustom && route && <CustomRun key={handed?.seq} start={handed?.input} idPrefix={idPrefix} questionId={questionId} coding={coding} route={route} value={value} reference={reference} />}
      {panel === "stress" && canStress && (
        <PracticeStress
          idPrefix={idPrefix}
          questionId={questionId}
          coding={coding}
          judge={judge!}
          value={value}
          reference={reference}
          onInput={canCustom ? (input) => (setHanded((h) => ({ input, seq: (h?.seq ?? 0) + 1 })), setPanel("custom")) : undefined}
        />
      )}
      {children}
    </div>
  );
}

function sampleResult(c: CodingCase, i: number, r: { verdict: Verdict; stdout: string; logs?: string; message?: string; timeMs: number }): CaseResult {
  return { label: `样例 ${i + 1}`, verdict: r.verdict, input: c.stdin, expected: c.expected, actual: r.stdout, logs: r.logs, message: r.message, timeMs: r.timeMs };
}

type CustomOutcome = { verdict: Verdict; output: string; logs?: string; message?: string; timeMs?: number };

/**
 * 自定义输入: runs the answer once on an input the learner writes (where the samples run). With a
 * reference solution (practice), it runs too, and the two outputs are compared.
 */
function CustomRun({
  start,
  idPrefix,
  questionId,
  coding,
  route,
  value,
  reference,
}: {
  /** The input to begin with (the first sample's otherwise). */
  start?: string;
  idPrefix: string;
  questionId: string;
  coding: Pick<CodingKey, "language" | "starter"> & Partial<CodingKey>;
  route: JudgeMode;
  value: CodeValue;
  reference?: CodeValue | null;
}) {
  const style = coding.style ?? "stdio";
  const labels = CASE_LABELS[style];
  const [input, setInput] = useState(start ?? coding.samples?.[0]?.stdin ?? "");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<CustomOutcome | null>(null);
  const [theirs, setTheirs] = useState<CustomOutcome | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const stopper = useRunStop();
  const placeholder = style === "function" ? "写一次调用，例如 twoSum([2, 7, 11, 15], 9)" : style === "sql" ? "CREATE TABLE …;\nINSERT INTO … VALUES …;" : "程序从标准输入读到的内容";

  async function once(code: CodeValue, where: JudgeMode, signal: AbortSignal): Promise<CustomOutcome> {
    if (where === "server") {
      const res = await callAction(() => runCustomCodeAction({ questionId, language: code.language, code: code.code, stdin: input }));
      if (!res.ok) throw new Error(res.message);
      return res.data;
    }
    const [r] = await runInBrowser(code.language, code.code, [{ stdin: input, expected: "" }], { timeLimitMs: coding.timeLimitMs, style, judge: false, signal });
    return { verdict: r.verdict, output: r.stdout, logs: r.logs, message: r.message, timeMs: r.timeMs };
  }

  async function run() {
    setBusy(true);
    setFailure(null);
    setMine(null);
    setTheirs(null);
    const signal = stopper.start();
    try {
      setMine(await once(value, route, signal));
      // The reference runs where it can: the browser for its languages, otherwise the judge service.
      const refRoute = reference ? ((BROWSER_LANGUAGES as readonly string[]).includes(reference.language) && reference.language !== "sql" ? "browser" : route === "server" ? "server" : null) : null;
      if (reference && (refRoute || style === "sql")) setTheirs(await once(reference, style === "sql" ? "browser" : refRoute!, signal).catch((e) => ({ verdict: "RE" as const, output: "", message: e instanceof Error ? e.message : String(e) })));
    } catch (e) {
      if (!(e instanceof RunStopped)) setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const same = mine && theirs && mine.verdict === "AC" && theirs.verdict === "AC" ? outputMatches(mine.output, theirs.output, { style, comparison: coding.comparison === "checker" ? "tokens" : coding.comparison, sqlOrdered: coding.sqlOrdered }) : null;
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft" aria-label="自定义输入">
      <label htmlFor={`${idPrefix}-custom`} className="block text-meta font-semibold tracking-wide text-ink-2">
        {labels.input}
      </label>
      <Textarea id={`${idPrefix}-custom`} rows={style === "sql" ? 5 : 3} value={input} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} className="font-mono text-sm" spellCheck={false} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => void run()} loading={busy} disabled={!value.code.trim()}>
          {!busy && <Play className="size-4" aria-hidden="true" />}
          运行
        </Button>
        {busy && (
          <Button variant="ghost" size="sm" onClick={stopper.stop}>
            <CircleStop className="size-4" aria-hidden="true" />
            停止
          </Button>
        )}
        <span className="text-xs text-ink-3">{reference ? "同时运行参考解，对照两者的结果" : "只运行，不判分"}</span>
        {mine?.timeMs !== undefined && <span className="tabular ml-auto text-xs text-ink-3">{mine.timeMs} ms</span>}
      </div>
      {failure && (
        <p className="flex items-start gap-2 rounded-xl bg-again-soft px-3 py-2 text-sm text-again" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {failure}
        </p>
      )}
      {mine && (
        <div className="grid min-w-0 gap-2 sm:grid-cols-2" role="status" aria-label="运行结果">
          {mine.verdict !== "AC" ? (
            <Output label={VERDICT_LABEL[mine.verdict]} text={mine.message ?? ""} className="sm:col-span-2" tone="error" />
          ) : theirs?.verdict === "AC" && same === false ? (
            <OutputCompare expected={theirs.output} actual={mine.output} labels={{ expected: "参考解", actual: labels.actual }} />
          ) : (
            <Output label={labels.actual} text={mine.output} className={theirs ? undefined : "sm:col-span-2"} />
          )}
          {theirs && same !== false && (theirs.verdict === "AC" ? <Output label="参考解" text={theirs.output} /> : <Output label="参考解没能运行" text={theirs.message ?? VERDICT_LABEL[theirs.verdict]} tone="error" />)}
          {same !== null && (
            <p className={clsx("flex items-center gap-1.5 text-sm font-medium sm:col-span-2", same ? "text-good" : "text-again")}>
              {same ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <XCircle className="size-4" aria-hidden="true" />}
              {same ? "与参考解的结果一致" : "与参考解的结果不同"}
            </p>
          )}
          {mine.logs && <Output label="控制台" text={mine.logs} className="sm:col-span-2" />}
        </div>
      )}
    </section>
  );
}

type StressDraft = { generator: CodeValue; reference: CodeValue | null };

/**
 * 对拍 in practice: the learner's generator, and the reference solution (its code stays hidden) or
 * a simple solution of their own, against the answer in the editor. Both programs are kept on this device.
 */
function PracticeStress({
  idPrefix,
  questionId,
  coding,
  judge,
  value,
  reference,
  onInput,
}: {
  idPrefix: string;
  questionId: string;
  coding: CodingSetup;
  judge: JudgeSetup;
  value: CodeValue;
  reference?: CodeValue | null;
  onInput?: (input: string) => void;
}) {
  const user = useOptionalUser();
  const style = coding.style ?? "stdio";
  const sample = coding.samples?.[0]?.stdin;
  const judgeLanguages = judge.mode === "server" ? (judge.languages ?? SERVER_LANGUAGES) : [];
  const runnable = (l: CodingLanguage) => runtimeFor(l, judgeLanguages) !== null;
  const generators = GENERATOR_LANGUAGES.filter(runnable);
  const answers = languagesFor(style, CODING_LANGUAGES).filter((l) => (style === "sql" || l !== "sql") && runnable(l));
  const key = user ? draftKey(user.id, `stress:${questionId}`) : null;
  const [draft, setDraft] = useState<StressDraft>(() => {
    const saved = key ? readDraft<StressDraft>(key)?.value : undefined;
    const generator = generators.find((l) => l === value.language) ?? generators.find((l) => l === "python") ?? generators[0];
    return saved ?? { generator: { language: generator, code: generatorTemplate(generator, style, sample) }, reference: null };
  });
  const [own, setOwn] = useState(!reference || !!draft.reference);
  const save = (next: StressDraft) => (setDraft(next), key && writeDraft(key, next));
  const starter = (l: CodingLanguage) => starterFor(l, { language: coding.language, starter: "", style: coding.style });
  const mine = draft.reference ?? { language: answers.includes(value.language) ? value.language : answers[0], code: starter(answers.includes(value.language) ? value.language : answers[0]) };
  const referenceProgram: StressProgram =
    !own && reference
      ? { value: reference, note: "用这道题的参考解对照，不显示它的代码。" }
      : { value: mine, languages: answers, onChange: (p) => save({ ...draft, reference: p }), starter, note: "写一份简单、肯定正确的解法，慢一点没关系" };
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft" aria-label="对拍">
      <div>
        <h3 className="text-meta font-semibold tracking-wide text-ink-2">对拍</h3>
        <p className="mt-1 text-sm text-ink-3">用随机数据反复比较你的代码和一份正确的解法，找出第一组结果不同的数据。不计入提交记录。</p>
      </div>
      <StressTest
        idPrefix={`${idPrefix}-stress`}
        generator={draft.generator}
        generatorLanguages={generators}
        onGenerator={(generator) => save({ ...draft, generator })}
        reference={referenceProgram}
        referenceChoice={
          reference && (
            <Segmented
              aria-label="用什么对照"
              size="sm"
              value={own ? "own" : "reference"}
              onChange={(v) => setOwn(v === "own")}
              options={[
                { value: "reference", label: "参考解" },
                { value: "own", label: "自己写一份" },
              ]}
            />
          )
        }
        subject={{ value, note: "就是上面编辑器里的代码，修改后可以直接再次对拍。" }}
        rules={{ style, comparison: coding.comparison, checker: coding.checker, sqlOrdered: coding.sqlOrdered }}
        sample={sample}
        timeLimitMs={coding.timeLimitMs ?? 2000}
        memoryLimitMb={coding.memoryLimitMb ?? 250}
        judgeLanguages={judgeLanguages}
        actions={
          onInput &&
          ((found) => (
            <Button variant="secondary" size="sm" onClick={() => onInput(found.input)}>
              <SquareTerminal className="size-4" aria-hidden="true" />
              用这组数据调试
            </Button>
          ))
        }
      />
    </section>
  );
}
