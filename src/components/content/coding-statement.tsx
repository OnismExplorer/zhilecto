import type { CodingKey } from "@/lib/question-types";
import { CASE_LABELS, DIALECT_LABEL } from "@/lib/coding-task";

/** Public task data only. Hidden tests never enter this component. */
export function CodingStatement({ coding }: { coding: Partial<CodingKey> | null }) {
  if (!coding) return null;
  const style = coding.style ?? "stdio";
  const labels = CASE_LABELS[style];
  return <section className="mt-5 space-y-4" aria-label="编程题说明">
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-3">
      {style === "function" && <span>函数模式：只需实现函数，不用读取输入或打印结果</span>}
      {style === "sql" && <span>{DIALECT_LABEL[coding.sqlDialect ?? "sqlite"]} 查询：每个用例在全新的数据库上运行{coding.sqlOrdered ? "，结果须按顺序" : "，行的顺序不影响判分"}</span>}
      <span>{coding.mode === "acm" ? "ACM · 全部通过" : "OI · 部分得分"}</span>
      <span>时间：{coding.timeLimitMs ?? 2000} ms / 用例</span>
      {style !== "sql" && <span>内存：{coding.memoryLimitMb ?? 250} MiB</span>}
      {coding.comparison === "checker" && style === "stdio" && <span>自定义判题：输出任一正确答案即可，样例输出仅供参考</span>}
    </p>
    {coding.samples?.map((sample, i) => <section key={i} className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">样例 {i + 1}</h3>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="min-w-0"><p className="mb-1 text-xs text-ink-3">{labels.input}</p><pre className="max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-sm"><code>{sample.stdin || "（空输入）"}</code></pre></div>
        <div className="min-w-0"><p className="mb-1 text-xs text-ink-3">{style === "stdio" ? "输出" : labels.expected}</p><pre className="max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-sm"><code>{sample.expected || "（空输出）"}</code></pre></div>
      </div>
    </section>)}
  </section>;
}
