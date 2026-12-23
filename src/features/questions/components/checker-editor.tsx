"use client";

import { FileCode2 } from "lucide-react";
import { CodeEditor } from "@/components/code/code-editor";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { CHECKER_LIMITS, CHECKER_TEMPLATES, type Checker } from "@/lib/coding-task";

/**
 * The custom checker (special judge) of a coding question: a small JavaScript or Python program
 * that decides whether an output is acceptable, for problems with several correct answers or a
 * tolerance. It runs wherever answers are judged (browser or judge service).
 */
export function CheckerEditor({ value, onChange }: { value: Checker; onChange: (c: Checker) => void }) {
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface-2 p-4" aria-label="自定义判题程序">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium">
          <FileCode2 className="size-4 text-pine" aria-hidden="true" />
          判题程序
        </h3>
        <div className="flex items-center gap-2">
          <Segmented aria-label="判题程序语言" size="sm" value={value.language} onChange={(language) => onChange({ ...value, language })} options={[{ value: "python", label: "Python" }, { value: "javascript", label: "JavaScript" }]} />
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, code: CHECKER_TEMPLATES[value.language] })}>
            {value.code.trim() ? "换成示例" : "插入示例"}
          </Button>
        </div>
      </div>
      <p className="text-meta leading-relaxed text-ink-3">
        每个用例运行一次：标准输入是一行 JSON <code className="rounded bg-paper-2 px-1">{'{"input", "output", "expected"}'}</code>（用例输入、作答程序的输出、用例里填写的参考输出）。
        第一行打印 <code className="rounded bg-paper-2 px-1">AC</code> 表示通过，其他内容表示不通过，之后的行作为提示显示给作答者。每次最多 {CHECKER_LIMITS.timeLimitMs / 1000} 秒。
      </p>
      <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg">
        <CodeEditor id="coding-checker" ariaLabel="判题程序代码" language={value.language} value={value.code} onChange={(code) => onChange({ ...value, code })} placeholder="# 读取 JSON，判断 output 是否正确，打印 AC 或 WA" className="min-h-48" />
      </div>
    </section>
  );
}
