"use client";

import { CircleStop, Dices, Plus } from "lucide-react";
import { useState } from "react";
import { ProgramEditor } from "@/components/code/program-editor";
import { StressTest } from "@/components/code/stress-test";
import { useRunStop } from "@/components/code/use-run-stop";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { answerCode, referenceCode } from "@/lib/coding-case-files";
import { starterFor } from "@/lib/coding-languages";
import { CASE_LABELS, casesThatFit, CODING_LIMITS, type Checker, type CodingCase, type Comparison, type CodingStyle } from "@/lib/coding-task";
import type { CodingLanguage } from "@/lib/question-types";
import { freshInputs, GENERATOR_LANGUAGES, generatorTemplate, RANDOM_COUNTS, seedsFrom, seedStdin, type GeneratorLanguage } from "@/lib/random-tests";
import { NO_OUTPUT, printsNothing, runProgram, runtimeFor, type Program } from "../run-programs";
import { referenceLanguages } from "./case-generator";

/** What the dialog works with, kept by the page so it survives closing: the programs, and the first seed not used yet. */
export type RandomState = { generator: Program | null; subject: Program | null; seed: number };
export const NO_RANDOM_STATE: RandomState = { generator: null, subject: null, seed: 1 };

type Mode = "cases" | "stress";
type Made = { seed: number; input: string; expected: string; /** Why there is no expected output. */ error?: string };
type Result = { made: Made[]; repeated: number; tooLong: number; empty: number; failed: { seed: number; label: string; message?: string }[]; computed: boolean };

const PAGE = 8;
const firstLine = (s: string) => s.split("\n").find((l) => l.trim()) ?? "";

/**
 * 随机数据: a generator program prints one input per seed. Either many hidden cases are made from
 * it, their outputs computed by the reference solution, or (对拍) the reference is compared with
 * another solution until an input shows them to differ, which can then be added as a case.
 */
export function RandomCases({
  open,
  onClose,
  state,
  onState,
  reference,
  onReference,
  language,
  style = "stdio",
  comparison,
  checker,
  sqlOrdered,
  answerMd,
  existing,
  timeLimitMs,
  memoryLimitMb,
  judgeLanguages,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  state: RandomState;
  onState: (s: RandomState) => void;
  /** The reference solution's code, shared with 「用代码生成输出」. */
  reference: Program | null;
  onReference: (p: Program) => void;
  language: CodingLanguage;
  style?: CodingStyle;
  comparison?: Comparison;
  checker?: Checker;
  sqlOrdered?: boolean;
  answerMd: string;
  existing: { samples: CodingCase[]; hidden: CodingCase[] };
  timeLimitMs: number;
  memoryLimitMb: number;
  judgeLanguages: readonly string[];
  /** Adds hidden cases; the dialog stays open after 对拍 found one. */
  onApply: (cases: CodingCase[], keepOpen?: boolean) => void;
}) {
  const answers = referenceLanguages(style, judgeLanguages);
  const generators = GENERATOR_LANGUAGES.filter((l) => runtimeFor(l, judgeLanguages));
  const sample = [...existing.samples, ...existing.hidden][0]?.stdin;
  const right = reference ?? referenceCode(answerMd, language, answers);
  const own = generators.find((l) => l === right.language) ?? "python";
  const generator = state.generator ?? { language: own, code: generatorTemplate(own, style, sample) };
  const starter = (l: CodingLanguage) => starterFor(l, { language: l, starter: "", style });
  const subject = state.subject ?? { language: right.language, code: starter(right.language) };
  const referenceStarter = (l: CodingLanguage) => answerCode(answerMd, [l])?.code ?? starter(l);

  const [mode, setMode] = useState<Mode>("cases");
  const [part, setPart] = useState<"generator" | "reference">("generator");
  const [count, setCount] = useState<number>(50);
  const [outputs, setOutputs] = useState<"compute" | "later">("compute");
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [stressing, setStressing] = useState(false);
  const stopper = useRunStop();
  const busy = !!progress || stressing;
  const all = [...existing.samples, ...existing.hidden];
  const room = CODING_LIMITS.cases - all.length;
  const ready = generator.code.trim() && (outputs === "later" || right.code.trim());

  const good = (result?.made ?? []).filter((m) => !m.error).map((m) => ({ stdin: m.input, expected: m.expected }));
  const fits = casesThatFit(all, good);
  const listed = result ? [...result.made].sort((a, b) => Number(!a.error) - Number(!b.error)) : [];

  async function run() {
    if (busy || !ready) return;
    setResult(null);
    setFailure(null);
    setPage(1);
    setProgress("正在准备…");
    const signal = stopper.start();
    const report = (what: string) => (p: { done: number; loading: boolean }) => setProgress(p.loading ? "正在加载 Python 运行环境（首次约 12 MB）…" : `${what} ${p.done}`);
    try {
      const seeds = seedsFrom(state.seed, Math.min(count, room));
      const runs = await runProgram(generator, seeds.map(seedStdin), { runtime: runtimeFor(generator.language, judgeLanguages)!, timeLimitMs: 5000, memoryLimitMb, signal, onProgress: report("正在生成数据") });
      const failed = runs.flatMap((r, i) => (r.ok ? [] : [{ seed: seeds[i], label: r.label, message: r.message }]));
      const { fresh, ...left } = freshInputs(runs.flatMap((r, i) => (r.ok ? [{ seed: seeds[i], input: r.output }] : [])), all.map((c) => c.stdin), CODING_LIMITS.caseChars);
      const answersTo = outputs === "compute" && fresh.length ? await runProgram(right, fresh.map((f) => f.input), { runtime: runtimeFor(right.language, judgeLanguages)!, style, sqlOrdered, timeLimitMs, memoryLimitMb, signal, onProgress: report("正在计算期望输出") }) : null;
      if (answersTo && printsNothing(answersTo, style)) return void (setPart("reference"), setFailure(`参考解答${NO_OUTPUT.label}：${NO_OUTPUT.message}。`));
      const made = fresh.map((f, i): Made => {
        const r = answersTo?.[i];
        if (!r) return { ...f, expected: "" };
        if (!r.ok) return { ...f, expected: "", error: `${r.label}${r.message && r.message !== r.label ? `：${r.message}` : ""}` };
        return r.output.length > CODING_LIMITS.caseChars ? { ...f, expected: "", error: `输出超过 ${CODING_LIMITS.caseChars} 字符` } : { ...f, expected: r.output };
      });
      setResult({ made, ...left, failed, computed: !!answersTo });
    } catch (e) {
      if (!signal.aborted) setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  }

  const changed = <T,>(fn: (v: T) => void) => (v: T) => (fn(v), setResult(null));
  const left = result && [result.repeated && `${result.repeated} 组与已有数据重复`, result.tooLong && `${result.tooLong} 组太长`, result.empty && `${result.empty} 组没有输出`, result.failed.length && `${result.failed.length} 组生成失败`].filter(Boolean);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title="随机数据与对拍"
      description="写一个数据生成器：它从标准输入读到一个种子（1、2、3…），打印一组输入数据。可以批量生成隐藏用例，也可以拿另一份解答来对拍，找出两者结果不同的数据。"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {mode === "stress" ? "关闭" : "取消"}
          </Button>
          {mode === "cases" && (
            <Button variant="primary" disabled={!fits || busy} onClick={() => (onState({ ...state, generator, seed: Math.max(...result!.made.map((m) => m.seed)) + 1 }), onApply(good.slice(0, fits)))}>
              {fits ? `添加 ${fits} 个隐藏用例` : "添加用例"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Segmented
          aria-label="用随机数据做什么"
          value={mode}
          onChange={setMode}
          options={[
            { value: "cases", label: "批量生成用例", disabled: busy },
            { value: "stress", label: "对拍", disabled: busy },
          ]}
        />

        {mode === "stress" ? (
          <StressTest
            idPrefix="case-stress"
            generator={generator}
            generatorLanguages={generators}
            onGenerator={(g) => onState({ ...state, generator: g })}
            reference={{ value: right, languages: answers, onChange: onReference, starter: referenceStarter, note: "确定正确的解答，默认取自参考答案" }}
            subject={{ value: subject, languages: answers, onChange: (p) => onState({ ...state, subject: p }), starter, note: "想检查的解答，例如更快的写法或常见的错误写法" }}
            rules={{ style, comparison, checker, sqlOrdered }}
            sample={sample}
            timeLimitMs={timeLimitMs}
            memoryLimitMb={memoryLimitMb}
            judgeLanguages={judgeLanguages}
            onBusy={setStressing}
            actions={(found) => {
              const c = { stdin: found.input, expected: found.expected };
              const there = all.some((x) => x.stdin === c.stdin);
              return (
                <Button variant="secondary" size="sm" disabled={there || !casesThatFit(all, [c])} onClick={() => onApply([c], true)}>
                  {!there && <Plus className="size-4" aria-hidden="true" />}
                  {there ? "已在用例中" : casesThatFit(all, [c]) ? "加入隐藏用例" : "用例已满"}
                </Button>
              );
            }}
          />
        ) : (
          <>
            <Segmented
              aria-label="编辑哪个程序"
              size="sm"
              value={part}
              onChange={setPart}
              options={[
                { value: "generator", label: "数据生成器" },
                { value: "reference", label: "参考解答" },
              ]}
            />
            {part === "generator" ? (
              <ProgramEditor
                key="generator"
                id="random-generator"
                label="数据生成器"
                note="读入一个种子，打印一组输入数据"
                value={generator}
                languages={generators}
                onChange={changed((g) => onState({ ...state, generator: g }))}
                starter={(l) => generatorTemplate(l as GeneratorLanguage, style, sample)}
                readOnly={busy}
                onRun={() => void run()}
              />
            ) : (
              <ProgramEditor key="reference" id="random-reference" label="参考解答" note="用它计算每组数据的期望输出，默认取自参考答案" value={right} languages={answers} onChange={changed(onReference)} starter={referenceStarter} readOnly={busy} onRun={() => void run()} />
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Select aria-label="生成组数" value={String(count)} disabled={busy} onChange={(e) => (setCount(Number(e.target.value)), setResult(null))} className="h-9! w-28!">
                {RANDOM_COUNTS.map((n) => (
                  <option key={n} value={n}>
                    {n} 组
                  </option>
                ))}
              </Select>
              <Segmented
                aria-label="期望输出"
                size="sm"
                value={outputs}
                onChange={changed(setOutputs)}
                options={[
                  { value: "compute", label: "用参考解答计算输出", disabled: busy },
                  { value: "later", label: "先只要输入", disabled: busy },
                ]}
              />
              <Button variant="secondary" size="sm" loading={!!progress} disabled={!ready || !room} onClick={() => void run()}>
                {!progress && <Dices className="size-4" aria-hidden="true" />}
                生成
              </Button>
              {progress && (
                <>
                  <span className="tabular text-sm text-ink-3" role="status">
                    {progress}
                  </span>
                  <Button variant="ghost" size="sm" onClick={stopper.stop}>
                    <CircleStop className="size-4" aria-hidden="true" />
                    停止
                  </Button>
                </>
              )}
              {!room && <span className="text-sm text-ink-3">用例已满 {CODING_LIMITS.cases} 个。</span>}
            </div>

            {failure && (
              <Alert tone="error" title="无法运行">
                {failure}
              </Alert>
            )}
            {result && !result.made.length && (
              <Alert tone="error" title={result.failed.length ? `数据生成器没能运行：${result.failed[0].label}` : "没有新的数据"}>
                {result.failed.length ? <pre className="mt-1 font-mono text-xs whitespace-pre-wrap">{result.failed[0].message}</pre> : `${left!.join("，")}。`}
              </Alert>
            )}
            {result && result.made.length > 0 && (
              <section aria-label="生成的数据" className="animate-reveal space-y-2">
                <p className="text-sm text-ink-2" role="status">
                  得到 {result.made.length} 组新数据
                  {result.made.length > good.length && `，其中 ${result.made.length - good.length} 组参考解答没能算出结果，不会添加`}
                  {fits < good.length && `；加上已有的用例会超过上限，只添加前 ${fits} 组`}。{left!.length > 0 && <span className="text-ink-3">{left!.join("，")}。</span>}
                </p>
                <div className="overflow-hidden rounded-2xl border border-line">
                  <table className="w-full table-fixed text-sm">
                    <thead className="bg-surface-2 text-left text-xs text-ink-3">
                      <tr>
                        <th scope="col" className="w-14 px-3 py-2 font-medium">种子</th>
                        <th scope="col" className="px-2 py-2 font-medium">{CASE_LABELS[style].input}</th>
                        <th scope="col" className="w-2/5 px-2 py-2 font-medium">{CASE_LABELS[style].expected}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {listed.slice((page - 1) * PAGE, page * PAGE).map((m) => (
                        <tr key={m.seed} className="align-top">
                          <td className="tabular px-3 py-2 text-ink-3">{m.seed}</td>
                          <td className="px-2 py-2">
                            <pre className="max-h-24 overflow-auto font-mono text-meta whitespace-pre-wrap [overflow-wrap:anywhere]">{m.input.length > 400 ? `${m.input.slice(0, 400)}…` : m.input.trimEnd()}</pre>
                          </td>
                          <td className="px-2 py-2">
                            {m.error ? (
                              <span className="text-meta text-again" title={m.error}>
                                {firstLine(m.error)}
                              </span>
                            ) : result.computed ? (
                              <pre className="max-h-24 overflow-auto font-mono text-meta whitespace-pre-wrap [overflow-wrap:anywhere]">{m.expected.length > 400 ? `${m.expected.slice(0, 400)}…` : m.expected.trimEnd() || "（空）"}</pre>
                            ) : (
                              <span className="text-meta text-ink-3">之后再生成</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {listed.length > PAGE && <Pagination page={page} total={listed.length} pageSize={PAGE} pageSizeOptions={[]} unit="组" onChange={setPage} />}
              </section>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
