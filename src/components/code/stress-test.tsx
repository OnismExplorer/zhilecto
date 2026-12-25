"use client";

import { CheckCircle2, CircleStop, Swords } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Select } from "@/components/ui/select";
import { stressTest, type Program, type StressEnd } from "@/features/questions/run-programs";
import { CASE_LABELS, VERDICT_LABEL, type Checker, type OutputRules } from "@/lib/coding-task";
import type { CodingLanguage } from "@/lib/question-types";
import { generatorTemplate, STRESS_ROUNDS, type GeneratorLanguage } from "@/lib/random-tests";
import { RunStopped } from "./browser-runner";
import { Output, OutputCompare } from "./case-results";
import { ProgramEditor } from "./program-editor";
import { useRunStop } from "./use-run-stop";

/** A program of the test as it is edited here, or one that is only used (`note` says which). */
export type StressProgram =
  | { value: Program; languages: readonly CodingLanguage[]; onChange: (p: Program) => void; starter: (l: CodingLanguage) => string; note: string }
  | { value: Program; note: string };

type Part = "generator" | "reference" | "subject";
const PART_LABEL: Record<Part, string> = { generator: "数据生成器", reference: "对照程序", subject: "被测程序" };

/**
 * 对拍: a generator makes an input per seed, the program under test and one known to be right both
 * run on it, and the first input they answer differently is shown with the two outputs. Programs
 * run where answers are judged; nothing is recorded.
 */
export function StressTest({
  idPrefix,
  generator,
  generatorLanguages,
  onGenerator,
  reference,
  subject,
  referenceChoice,
  rules,
  sample,
  timeLimitMs,
  memoryLimitMb,
  judgeLanguages,
  actions,
  onBusy,
}: {
  idPrefix: string;
  generator: Program;
  generatorLanguages: readonly GeneratorLanguage[];
  onGenerator: (p: Program) => void;
  reference: StressProgram;
  subject: StressProgram;
  /** Shown above the reference (e.g. a choice between two of them). */
  referenceChoice?: ReactNode;
  rules: OutputRules & { checker?: Checker };
  /** A public sample's input: names the function a generated call calls. */
  sample?: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  judgeLanguages: readonly string[];
  /** What to do with an input that was found. */
  actions?: (found: Extract<StressEnd, { kind: "found" }>) => ReactNode;
  onBusy?: (busy: boolean) => void;
}) {
  const style = rules.style ?? "stdio";
  const labels = CASE_LABELS[style];
  const [part, setPart] = useState<Part>("generator");
  const [rounds, setRounds] = useState<number>(200);
  const [progress, setProgress] = useState<{ done: number; loading: boolean } | null>(null);
  const [end, setEnd] = useState<StressEnd | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [stopped, setStopped] = useState(0);
  const stopper = useRunStop();
  const busy = !!progress;
  const ready = [generator, reference.value, subject.value].every((p) => p.code.trim());
  // The seed a further run starts from: after the input found last, or after all that came out alike.
  const [next, setNext] = useState(1);

  async function run(first: number) {
    if (busy || !ready) return;
    setEnd(null);
    setFailure(null);
    setStopped(0);
    setProgress({ done: 0, loading: false });
    onBusy?.(true);
    const signal = stopper.start();
    let done = 0;
    try {
      const result = await stressTest({ generator, reference: reference.value, subject: subject.value, judgeLanguages, rules, timeLimitMs, memoryLimitMb, from: first, rounds, signal, onProgress: (p) => ((done = p.done), setProgress(p)) });
      setEnd(result);
      setNext(result.kind === "found" ? result.seed + 1 : first + rounds);
    } catch (e) {
      if (signal.aborted || e instanceof RunStopped) setStopped(done || -1);
      else setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
      onBusy?.(false);
    }
  }

  const change = <T,>(fn: (v: T) => void) => (v: T) => (fn(v), setEnd(null), setStopped(0));
  const shown: StressProgram =
    part === "generator"
      ? {
          value: generator,
          languages: generatorLanguages,
          onChange: onGenerator,
          starter: (l) => generatorTemplate(l as GeneratorLanguage, style, sample, rules.signature),
          note: "读入一个种子，打印一组输入数据",
        }
      : part === "reference"
        ? reference
        : subject;

  return (
    <div className="space-y-3">
      <Segmented
        aria-label="对拍的程序"
        size="sm"
        value={part}
        onChange={setPart}
        options={(["generator", "reference", "subject"] as const).map((value) => ({ value, label: PART_LABEL[value] }))}
      />
      {part === "reference" && referenceChoice}
      {"onChange" in shown ? (
        <ProgramEditor key={part} id={`${idPrefix}-${part}`} label={PART_LABEL[part]} note={shown.note} value={shown.value} languages={shown.languages} onChange={change(shown.onChange)} starter={shown.starter} readOnly={busy} onRun={() => void run(1)} />
      ) : (
        <p className="rounded-xl bg-paper-2/70 px-3 py-2.5 text-sm text-ink-2">{shown.note}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="对拍组数" value={String(rounds)} disabled={busy} onChange={(e) => setRounds(Number(e.target.value))} className="h-9! w-28!">
          {STRESS_ROUNDS.map((n) => (
            <option key={n} value={n}>
              {n} 组
            </option>
          ))}
        </Select>
        <Button variant="secondary" size="sm" loading={busy} disabled={!ready} onClick={() => void run(1)}>
          {!busy && <Swords className="size-4" aria-hidden="true" />}
          开始对拍
        </Button>
        {(end?.kind === "found" || end?.kind === "same") && !busy && (
          <Button variant="ghost" size="sm" onClick={() => void run(next)}>
            换一批数据继续
          </Button>
        )}
        {progress && (
          <>
            <span className="tabular text-sm text-ink-3" role="status">
              {progress.loading ? "正在加载 Python 运行环境（首次约 12 MB）…" : `已对拍 ${progress.done} / ${rounds} 组`}
            </span>
            <Button variant="ghost" size="sm" onClick={stopper.stop}>
              <CircleStop className="size-4" aria-hidden="true" />
              停止
            </Button>
          </>
        )}
        {stopped !== 0 && <span className="text-sm text-ink-3" role="status">{stopped > 0 ? `已停止，前 ${stopped} 组结果一致` : "已停止"}</span>}
      </div>

      {failure && (
        <Alert tone="error" title="无法运行">
          {failure}
        </Alert>
      )}
      {end?.kind === "broken" && (
        <Alert tone="error" title={`${PART_LABEL[end.who]}没能运行（种子 ${end.seed}）：${end.label}`}>
          {end.message && end.message !== end.label && <pre className="mt-1 font-mono text-xs whitespace-pre-wrap">{end.message}</pre>}
          {end.input !== undefined && <Output label={labels.input} text={end.input} className="mt-2" />}
        </Alert>
      )}
      {end?.kind === "same" && (
        <p className="flex items-start gap-2 rounded-xl bg-good-soft px-3 py-2.5 text-sm text-good" role="status">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {end.compared} 组不同的数据，两份程序的结果都一致。
            {end.compared === 1 && end.repeated > 0
              ? "生成器对每个种子都给出同样的数据，请检查它有没有用读入的种子。"
              : end.repeated > 0 && `另有 ${end.repeated} 组数据重复，没有再比较。`}
          </span>
        </p>
      )}
      {end?.kind === "found" && (
        <section aria-label="对拍结果" className="animate-reveal space-y-3 rounded-2xl border border-again/30 bg-again-soft/30 p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h4 className="text-sm font-semibold text-again" role="status">找到一组{end.label === VERDICT_LABEL.WA ? "结果不同" : `${end.label}`}的数据</h4>
            <span className="tabular text-xs text-ink-3">种子 {end.seed}</span>
          </div>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            <Output label={labels.input} text={end.input} className="sm:col-span-2" />
            {end.label !== VERDICT_LABEL.WA ? (
              <>
                <Output label={PART_LABEL.reference} text={end.expected} />
                <Output label={PART_LABEL.subject} text={end.message ?? end.label} tone="error" />
              </>
            ) : rules.comparison === "checker" ? (
              <>
                <Output label={PART_LABEL.reference} text={end.expected} />
                <Output label={PART_LABEL.subject} text={end.actual} />
                {end.message && <Output label="判题程序" text={end.message} className="sm:col-span-2" />}
              </>
            ) : (
              <OutputCompare expected={end.expected} actual={end.actual} labels={{ expected: PART_LABEL.reference, actual: PART_LABEL.subject }} />
            )}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions(end)}</div>}
        </section>
      )}
    </div>
  );
}
