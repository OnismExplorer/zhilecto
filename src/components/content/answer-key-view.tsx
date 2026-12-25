import { clsx } from "clsx";
import { Check, X } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { optionLetter, shuffled, type AnswerKey, type BlankKey, type ChoiceOption, type CodingKey, type DesignKey, type OrderingKey, type OutputKey, type QuestionType } from "@/lib/question-types";
import { SHOWN_ORDER } from "@/lib/speech";
import { Board } from "@/components/board/board";

/** Read-only view of a question's options and answer key (detail pages, shared banks). */
export function AnswerKeyView({
  type,
  options,
  answerKey,
  bankRef,
  hideKey = false,
}: {
  type: QuestionType;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  /** Shared-bank token or id, for images inside options. */
  bankRef?: string;
  /** Show the options only (e.g. above a collapsed answer). */
  hideKey?: boolean;
}) {
  // 代码输出题: the code is part of the question.
  if (type === "output" && answerKey) {
    const k = answerKey as OutputKey;
    return (
      <div className="space-y-3">
        <Markdown>{"````" + k.language + "\n" + k.code + "\n````"}</Markdown>
        {!hideKey && (
          <div>
            <p className="mb-1 text-xs font-medium text-good">真实输出</p>
            <pre className="rounded-xl bg-good-soft px-4 py-3 font-mono text-sm whitespace-pre-wrap text-ink">{k.expected}</pre>
          </div>
        )}
      </div>
    );
  }
  // 排序题: hidden, the items are listed out of order (the stored order is the answer).
  if (type === "ordering" && options) {
    const order = hideKey ? shuffled(options.map((o) => o.id), SHOWN_ORDER) : ((answerKey as OrderingKey | null)?.order ?? options.map((o) => o.id));
    return (
      <ol className="grid gap-2" aria-label={hideKey ? "待排序的各项" : "正确顺序"}>
        {order.map((id, i) => {
          const o = options.find((x) => x.id === id);
          if (!o) return null;
          return (
            <li key={id} className={clsx("flex items-start gap-3 rounded-2xl border px-4 py-3", hideKey ? "border-line bg-surface" : "border-good/50 bg-good-soft")}>
              <span className={clsx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-meta font-semibold", hideKey ? "bg-paper-2 text-ink-2" : "bg-good text-on-pine")} aria-hidden="true">
                {hideKey ? "·" : i + 1}
              </span>
              <span className="min-w-0 flex-1 text-body">
                <Markdown className="prose-option" bankRef={bankRef}>
                  {o.md}
                </Markdown>
              </span>
            </li>
          );
        })}
      </ol>
    );
  }
  if (hideKey && type !== "single" && type !== "multiple") return null;
  if ((type === "single" || type === "multiple") && options) {
    const correct = hideKey ? new Set<string | undefined>() : new Set(type === "single" ? [(answerKey as { correct: string } | null)?.correct] : ((answerKey as { correct: string[] } | null)?.correct ?? []));
    return (
      <ol className="grid gap-2">
        {options.map((o, i) => {
          const ok = correct.has(o.id);
          return (
            <li key={o.id} className={clsx("flex items-start gap-3 rounded-2xl border px-4 py-3", ok ? "border-good/50 bg-good-soft" : "border-line bg-surface")}>
              <span
                className={clsx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-meta font-semibold", ok ? "bg-good text-on-pine" : "bg-paper-2 text-ink-2")}
                aria-hidden="true"
              >
                {ok ? <Check className="size-4" /> : optionLetter(i)}
              </span>
              <span className="min-w-0 flex-1 text-body">
                <span className="sr-only">{optionLetter(i)}. </span>
                <Markdown className="prose-option" bankRef={bankRef}>
                  {o.md}
                </Markdown>
              </span>
              {ok && <span className="shrink-0 text-xs font-medium text-good">正确选项</span>}
            </li>
          );
        })}
      </ol>
    );
  }
  if (type === "design") {
    const board = (answerKey as DesignKey | null)?.board;
    return board ? <Board value={board} readOnly label="参考架构图" /> : null;
  }
  if (type === "judge" && answerKey) {
    const v = (answerKey as { correct: boolean }).correct;
    return (
      <p className="inline-flex items-center gap-2 rounded-xl bg-good-soft px-4 py-2 font-medium text-good">
        {v ? <Check className="size-4" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />}
        答案：{v ? "正确" : "错误"}
      </p>
    );
  }
  if (type === "blank" && answerKey) {
    const k = answerKey as BlankKey;
    return (
      <div className="space-y-2">
        <ol className="grid gap-1.5">
          {k.blanks.map((b, i) => (
            <li key={i} className="flex items-baseline gap-3 text-body">
              <span className="w-14 shrink-0 text-sm text-ink-3 tabular">第 {i + 1} 空</span>
              <span className="font-medium">{b.join(" / ")}</span>
            </li>
          ))}
        </ol>
        <p className="text-xs text-ink-3">
          {k.ordered ? "按顺序判分" : "不区分答案顺序"} · {k.caseSensitive ? "区分大小写" : "不区分大小写"}
        </p>
      </div>
    );
  }
  if (type === "coding" && answerKey) {
    const k = answerKey as CodingKey;
    return (
      <div className="space-y-2">
        <p className="text-sm text-ink-3">
          语言：<span className="font-mono text-ink-2">{k.language}</span>
        </p>
        {k.starter.trim() && <Markdown>{"```" + k.language + "\n" + k.starter + "\n```"}</Markdown>}
      </div>
    );
  }
  return null;
}
