"use client";

import { clsx } from "clsx";
import { Code2, GitCompare, History } from "lucide-react";
import { useState } from "react";
import { LineDiff } from "@/components/content/line-diff";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { VERDICT_LABEL } from "@/lib/coding-task";
import { describeDuration } from "@/lib/duration";
import type { CodingLanguage } from "@/lib/question-types";
import type { CodeSubmissionView } from "../coding";

export type Submission = Omit<CodeSubmissionView, "createdAt"> & { createdAt: Date | string };

export function SubmissionVerdict({ s }: { s: Pick<Submission, "verdict" | "passed" | "total"> }) {
  return (
    <span className={clsx("tabular text-sm font-semibold whitespace-nowrap", s.verdict === "AC" ? "text-good" : "text-again")}>
      {VERDICT_LABEL[s.verdict]} · {s.passed} / {s.total}
    </span>
  );
}

const languageOf = (s: Submission) => LANGUAGE_LABEL[s.language as CodingLanguage] ?? s.language;
const action = "flex h-8 items-center gap-1 rounded-lg px-2 text-xs";

/**
 * Submissions, the latest first: verdict, language, time spent, and what changed since the one
 * before. In practice (`onLoad`) an earlier one goes back into the editor; elsewhere its code is shown.
 */
export function SubmissionHistory({ title, submissions, onLoad, when }: { title: string; submissions: Submission[]; onLoad?: (s: Submission) => void; /** How to show the time of a submission (default: the time of day). */ when?: Record<string, string> }) {
  // One submission is open at a time: its changes since the one before, or its code.
  const [open, setOpen] = useState<{ id: string; show: "diff" | "code" } | null>(null);
  const toggle = (id: string, show: "diff" | "code") => setOpen(open?.id === id && open.show === show ? null : { id, show });
  return (
    <section aria-label="提交记录" className="rounded-2xl border border-line bg-surface p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-meta font-semibold tracking-wide text-ink-3">
        <History className="size-4" aria-hidden="true" />
        {title}（{submissions.length}）
      </h3>
      <ol className="divide-y divide-line/70">
        {submissions.map((s, i) => {
          const before = submissions[i + 1];
          const number = submissions.length - i;
          const shown = open?.id === s.id ? open.show : null;
          return (
            <li key={s.id} className="text-sm">
              <div className="flex min-h-10 flex-wrap items-center gap-x-3 py-1">
                <span className="tabular w-6 text-ink-3">#{number}</span>
                <SubmissionVerdict s={s} />
                <span className="text-xs text-ink-3">{languageOf(s)}</span>
                {s.spentMs !== null && <span className="tabular text-xs text-ink-3">用时 {describeDuration(s.spentMs)}</span>}
                <span className={clsx("tabular text-xs text-ink-3", !when && "hidden sm:inline")}>{when?.[s.id] ?? new Date(s.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
                <span className="ml-auto flex items-center gap-1">
                  {before && (
                    <button type="button" onClick={() => toggle(s.id, "diff")} aria-expanded={shown === "diff"} aria-label={`对比第 ${number - 1} 次与第 ${number} 次提交`} className={clsx(action, "text-ink-2 hover:bg-paper-2")}>
                      <GitCompare className="size-3.5" aria-hidden="true" />
                      与上次对比
                    </button>
                  )}
                  {onLoad ? (
                    <button type="button" onClick={() => onLoad(s)} className={clsx(action, "text-pine hover:bg-pine-soft")}>
                      载入代码
                    </button>
                  ) : (
                    <button type="button" onClick={() => toggle(s.id, "code")} aria-expanded={shown === "code"} aria-label={`第 ${number} 次提交的代码`} className={clsx(action, "text-pine hover:bg-pine-soft")}>
                      <Code2 className="size-3.5" aria-hidden="true" />
                      代码
                    </button>
                  )}
                </span>
              </div>
              {shown === "code" && <pre className="mb-3 max-h-96 overflow-auto rounded-xl border border-line bg-code-bg px-3 py-2 font-mono text-xs leading-relaxed text-white/85" tabIndex={0}>{s.code}</pre>}
              {shown === "diff" && before && (
                <div className="mb-3 overflow-hidden rounded-xl border border-line bg-paper-2/40">
                  <p className="border-b border-line px-3 py-1.5 text-xs text-ink-3">
                    第 {number - 1} 次（{VERDICT_LABEL[before.verdict]}）→ 第 {number} 次（{VERDICT_LABEL[s.verdict]}）{before.language !== s.language && " · 换了语言"}
                  </p>
                  {before.code === s.code ? (
                    <p className="px-3 py-2 text-xs text-ink-3">两次提交的代码相同。</p>
                  ) : (
                    <LineDiff before={before.code} after={s.code} label={`第 ${number - 1} 次到第 ${number} 次的代码改动`} removed="上次有、这次删掉：" added="这次新增：" />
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
