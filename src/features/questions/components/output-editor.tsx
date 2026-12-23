"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { VERDICT_LABEL } from "@/lib/coding-task";
import { OUTPUT_LANGUAGES } from "@/lib/question-types";
import type { QuestionFormValues } from "../form-values";

/** The error alone: without its place, the hint after it, or Python's traceback before it. */
const errorLine = (message: string) => `${(message.trim().startsWith("Traceback") ? message.trim().split("\n").at(-1)! : message.trim()).replace(/(?:（[^（）]*）)+$/, "")}\n`;

/**
 * 代码输出题: the snippet, and what it prints. 「运行得出输出」 runs it in the browser (the same
 * workers that judge coding answers) and writes the real output, so the answer is never a guess.
 */
export function OutputEditor({ values: v, onChange, error }: { values: QuestionFormValues; onChange: (v: QuestionFormValues) => void; error?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof QuestionFormValues>(key: K, value: QuestionFormValues[K]) => onChange({ ...v, [key]: value });

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      const { runInBrowser } = await import("@/components/code/browser-runner");
      const [r] = await runInBrowser(v.outputLanguage, v.outputCode, [{ stdin: "", expected: "" }], { judge: false, timeLimitMs: 3000 });
      if (r.verdict !== "AC") setProblem(`${VERDICT_LABEL[r.verdict]}：${r.message ?? ""}`);
      // A program that threw has an answer too: what it printed, then the error's name and message.
      if (r.verdict === "AC" || r.verdict === "RE") onChange({ ...v, outputExpected: r.stdout + (r.verdict === "RE" ? errorLine(r.message ?? "") : "") });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4" aria-label="代码输出题设置">
      <Field label="语言" htmlFor="output-lang">
        <Select id="output-lang" value={v.outputLanguage} onChange={(e) => set("outputLanguage", e.target.value as QuestionFormValues["outputLanguage"])}>
          {OUTPUT_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_LABEL[l]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="代码" htmlFor="output-code" required hint="作答时显示在题干下方。事件循环、闭包、this、Promise 顺序这类题最适合。">
        <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg">
          <CodeEditor id="output-code" value={v.outputCode} onChange={(code) => set("outputCode", code)} language={v.outputLanguage} placeholder="// 学习者要预测这段代码的输出" className="max-h-[50vh] min-h-40 overflow-auto" />
        </div>
      </Field>
      <Field
        label="真实输出"
        htmlFor="output-expected"
        required
        error={error}
        hint="点「运行得出输出」在浏览器里真实运行并填入；也可以手动修改。比较时忽略行尾空格和末尾空行。"
        aside={
          <Button size="sm" variant="secondary" onClick={() => void run()} loading={busy} disabled={!v.outputCode.trim()}>
            {!busy && <Play className="size-4" aria-hidden="true" />}
            运行得出输出
          </Button>
        }
      >
        <Textarea id="output-expected" rows={5} value={v.outputExpected} onChange={(e) => set("outputExpected", e.target.value)} className="font-mono text-sm" spellCheck={false} />
      </Field>
      {problem && (
        <p className="text-sm break-words whitespace-pre-wrap text-again" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
