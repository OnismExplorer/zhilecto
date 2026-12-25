"use client";

import { clsx } from "clsx";
import { useMemo, useRef } from "react";
import { Check, X } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { Input, Textarea } from "@/components/ui/field";
import { CODING_LANGUAGES, gradeOutput, normalizeBlank, optionLetter, type AnswerKey, type BlankKey, type ChoiceOption, type CodingKey, type CodingLanguage, type OrderingKey, type OutputKey, type QuestionType, type Response } from "@/lib/question-types";
import { OrderingInput } from "./ordering-input";
import { OutputCompare } from "@/components/code/case-results";
import { starterFor } from "@/lib/coding-languages";
import { useFlip } from "@/lib/motion/flip";
import { CodingWorkbench, type JudgeSetup } from "@/components/code/coding-workbench";
import { LIMITS } from "@/lib/validation/limits";
import { EMPTY_BOARD } from "@/lib/design-board";
import { DesignAnswer, DesignInput } from "./design-answer";

export type AnswerQuestion = {
  type: QuestionType;
  /** Options in display order (already shuffled for this attempt). */
  options: ChoiceOption[] | null;
  /** Option ids as authored: revealed answers return to this order, matching the explanation's letters. */
  authoredOrder?: string[] | null;
  /** Number of blanks (the answers themselves are not needed to render inputs). */
  blankCount: number;
  coding: (Pick<CodingKey, "language" | "starter"> & Partial<CodingKey>) | null;
  /** Coding: the question (code drafts, running samples) and how answers can be run. */
  questionId?: string;
  judge?: JudgeSetup;
  /** 代码输出题: the snippet whose output is asked for (part of the question, not of the answer). */
  snippet?: Pick<OutputKey, "language" | "code"> | null;
};

/** How many blanks a key has, and coding details, without exposing the answers. */
export function answerShape(type: QuestionType, options: ChoiceOption[] | null, key: AnswerKey | null, authoredOrder?: string[] | null): AnswerQuestion {
  return {
    type,
    options,
    authoredOrder,
    blankCount: type === "blank" && key ? (key as BlankKey).blanks.length : 0,
    coding: type === "coding" && key ? (key as CodingKey) : type === "coding" ? { language: "javascript", starter: "" } : null,
    snippet: type === "output" && key ? { language: (key as OutputKey).language, code: (key as OutputKey).code } : null,
  };
}

export function emptyResponse(q: AnswerQuestion): Response {
  switch (q.type) {
    case "single":
      return { kind: "single", choice: null };
    case "multiple":
      return { kind: "multiple", choices: [] };
    case "judge":
      return { kind: "judge", value: null };
    case "blank":
      return { kind: "blank", blanks: Array.from({ length: q.blankCount }, () => "") };
    case "coding":
      return { kind: "code", code: q.coding ? starterFor(q.coding.language, q.coding) : "", language: q.coding?.language };
    case "ordering":
      return { kind: "order", order: (q.options ?? []).map((o) => o.id) };
    case "design":
      return { kind: "design", board: EMPTY_BOARD, text: "" };
    default:
      return { kind: "text", text: "" };
  }
}

type Reveal = { key: AnswerKey | null; celebrate?: boolean };

/**
 * Revealed, the correct answer is green whether or not it was chosen (the label says which), a
 * wrong choice red. `celebrate` plays the reveal effects (a sweep of light over the right answer,
 * a shake of the wrong one) — only on the answer just given, not when looking back.
 */
const tone = (state: "neutral" | "selected" | "right" | "wrong" | "missed", celebrate = false) =>
  clsx(
    "border transition-[border-color,background-color,box-shadow]",
    state === "neutral" && "border-line-strong bg-surface shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-[color-mix(in_oklab,var(--ink)_22%,var(--line-strong))] hover:shadow-card",
    // Chosen: a ring a few pixels off the card's own edge, rather than drawn on top of it.
    state === "selected" && "border-[color-mix(in_oklab,var(--pine)_45%,var(--line-strong))] bg-[color-mix(in_oklab,var(--pine-soft)_70%,var(--surface))] outline-[1.5px] outline-offset-[3px] outline-pine outline-solid",
    (state === "right" || state === "missed") && "border-good bg-good-soft",
    state === "wrong" && "border-again bg-again-soft",
    celebrate && (state === "right" || state === "missed") && "zl-answer-right",
    celebrate && state === "wrong" && "zl-answer-wrong",
  );

/**
 * Answer controls for every question type. With `reveal`, the correct answer is marked
 * (✓ 正确 / 正确答案, ✗ 你的选择) — labels, not color alone.
 */
export function AnswerInput({
  question: q,
  value,
  onChange,
  disabled,
  reveal,
  idPrefix = "ans",
}: {
  question: AnswerQuestion;
  value: Response | null;
  onChange: (r: Response) => void;
  disabled?: boolean;
  reveal?: Reveal;
  idPrefix?: string;
}) {
  const v = value ?? emptyResponse(q);

  if ((q.type === "single" || q.type === "multiple") && q.options) {
    return <ChoiceOptions q={q} options={q.options} value={v} onChange={onChange} disabled={disabled} reveal={reveal} />;
  }

  if (q.type === "design") {
    const answer = v.kind === "design" ? v : { kind: "design" as const, board: EMPTY_BOARD, text: "" };
    return disabled ? <DesignAnswer value={answer} /> : <DesignInput value={answer} onChange={onChange} idPrefix={idPrefix} />;
  }

  if (q.type === "judge") {
    const val = v.kind === "judge" ? v.value : null;
    const right = reveal?.key ? (reveal.key as { correct: boolean }).correct : null;
    return (
      <div role="radiogroup" aria-label="判断" className="grid grid-cols-2 gap-3">
        {[true, false].map((b) => {
          const state = reveal ? (b === right ? (val === b ? "right" : "missed") : val === b ? "wrong" : "neutral") : val === b ? "selected" : "neutral";
          return (
            <button
              key={String(b)}
              type="button"
              role="radio"
              aria-checked={val === b}
              disabled={disabled || !!reveal}
              onClick={() => onChange({ kind: "judge", value: b })}
              className={clsx("relative flex h-16 items-center justify-center gap-2 overflow-hidden rounded-2xl text-base font-semibold", tone(state, reveal?.celebrate))}
            >
              {b ? <Check className="size-5" aria-hidden="true" /> : <X className="size-5" aria-hidden="true" />}
              {b ? "正确" : "错误"}
              {reveal && b === right && <span className="text-xs font-normal text-good">（答案）</span>}
            </button>
          );
        })}
      </div>
    );
  }

  if (q.type === "blank") {
    const blanks = v.kind === "blank" ? v.blanks : [];
    const key = reveal?.key as BlankKey | undefined;
    const ok = (i: number) => {
      if (!key) return null;
      const a = normalizeBlank(blanks[i] ?? "", key.caseSensitive);
      if (!a) return false;
      return key.ordered ? key.blanks[i].some((x) => normalizeBlank(x, key.caseSensitive) === a) : key.blanks.some((set) => set.some((x) => normalizeBlank(x, key.caseSensitive) === a));
    };
    return (
      <div className="grid gap-2.5">
        {Array.from({ length: q.blankCount }, (_, i) => {
          const state = ok(i);
          return (
            <div key={i} className="flex items-center gap-3">
              <label htmlFor={`${idPrefix}-blank-${i}`} className="w-14 shrink-0 text-sm text-ink-3 tabular">
                第 {i + 1} 空
              </label>
              <Input
                id={`${idPrefix}-blank-${i}`}
                value={blanks[i] ?? ""}
                disabled={disabled || !!reveal}
                autoComplete="off"
                onChange={(e) => onChange({ kind: "blank", blanks: Array.from({ length: q.blankCount }, (_, j) => (j === i ? e.target.value : (blanks[j] ?? ""))) })}
                data-state={state === true ? "right" : state === false ? "wrong" : undefined}
                className={clsx(reveal?.celebrate && state === true && "zl-answer-right", reveal?.celebrate && state === false && "zl-answer-wrong")}
              />
              {state !== null && (
                <span className={clsx("shrink-0 text-xs font-medium", state ? "text-good" : "text-again")}>{state ? "✓ 正确" : "✗"}</span>
              )}
            </div>
          );
        })}
        {key && (
          <p className="rounded-xl bg-paper-2/70 px-3 py-2 text-sm text-ink-2">
            参考答案：{key.blanks.map((b, i) => `（${i + 1}）${b.join(" / ")}`).join("；")}
            {!key.ordered && "（不区分顺序）"}
          </p>
        )}
      </div>
    );
  }

  if (q.type === "ordering" && q.options) {
    return (
      <OrderingInput
        options={q.options}
        order={v.kind === "order" ? v.order : q.options.map((o) => o.id)}
        onChange={(order) => onChange({ kind: "order", order })}
        disabled={disabled}
        reveal={reveal ? (reveal.key as OrderingKey | null) : undefined}
        celebrate={reveal?.celebrate}
      />
    );
  }

  if (q.type === "output") {
    const text = v.kind === "text" ? v.text : "";
    const key = reveal?.key as OutputKey | null | undefined;
    const grade = key ? gradeOutput(key.expected, text) : null;
    return (
      <div className="space-y-3">
        {q.snippet && <OutputSnippet snippet={q.snippet} />}
        {key ? (
          grade?.correct ? (
            <div className={clsx("rounded-2xl border border-good bg-good-soft p-3", reveal?.celebrate && "zl-answer-right")}>
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-good">
                <Check className="size-4" aria-hidden="true" />
                与真实输出一致
              </p>
              <pre className="font-mono text-sm whitespace-pre-wrap">{key.expected}</pre>
            </div>
          ) : (
            <div className={clsx("grid min-w-0 gap-2 rounded-2xl border border-again/30 bg-again-soft/30 p-3 sm:grid-cols-2", reveal?.celebrate && "zl-answer-wrong")}>
              <OutputCompare expected={key.expected} actual={text} labels={{ expected: "真实输出", actual: "你的答案" }} />
            </div>
          )
        ) : (
          <Textarea
            id={`${idPrefix}-output`}
            aria-label="这段代码的输出"
            rows={4}
            value={text}
            disabled={disabled}
            spellCheck={false}
            className="font-mono text-sm"
            onChange={(e) => onChange({ kind: "text", text: e.target.value })}
            placeholder="逐行写下这段代码会打印的内容"
          />
        )}
      </div>
    );
  }

  if (q.type === "coding") {
    const coding = q.coding ?? { language: "javascript" as const, starter: "" };
    const language: CodingLanguage = v.kind === "code" && (CODING_LANGUAGES as readonly string[]).includes(v.language ?? "") ? (v.language as CodingLanguage) : coding.language;
    return (
      <CodingWorkbench
        idPrefix={idPrefix}
        questionId={q.questionId ?? idPrefix}
        coding={coding}
        judge={q.judge}
        value={{ language, code: v.kind === "code" ? v.code : "" }}
        onChange={(c) => onChange({ kind: "code", code: c.code, language: c.language })}
        readOnly={disabled || !!reveal}
      />
    );
  }

  return (
    <Textarea
      id={`${idPrefix}-text`}
      aria-label="我的回答"
      rows={6}
      maxLength={LIMITS.answerMax}
      value={v.kind === "text" ? v.text : ""}
      disabled={disabled}
      onChange={(e) => onChange({ kind: "text", text: e.target.value })}
      placeholder="写下你的回答（可选，也可以只在心里回答）"
    />
  );
}

/**
 * Choice options. While answering they are in this attempt's (shuffled) order; once revealed they
 * glide back to the authored order with its letters, so "答案为 B" in the explanation matches.
 */
function ChoiceOptions({
  q,
  options,
  value: v,
  onChange,
  disabled,
  reveal,
}: {
  q: AnswerQuestion;
  options: ChoiceOption[];
  value: Response;
  onChange: (r: Response) => void;
  disabled?: boolean;
  reveal?: Reveal;
}) {
  const list = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    if (!reveal || !q.authoredOrder?.length) return options;
    const pos = new Map(q.authoredOrder.map((id, i) => [id, i]));
    return [...options].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
  }, [options, q.authoredOrder, reveal]);
  useFlip(list, shown.map((o) => o.id).join());
  const reordered = shown.some((o, i) => o.id !== options[i]?.id);
  const chosen = v.kind === "single" ? (v.choice ? [v.choice] : []) : v.kind === "multiple" ? v.choices : [];
  const correct = reveal?.key ? (q.type === "single" ? [(reveal.key as { correct: string }).correct] : (reveal.key as { correct: string[] }).correct) : [];
  return (
    <div>
      <div ref={list} role={q.type === "single" ? "radiogroup" : "group"} aria-label="选项" className="grid gap-3">
        {q.type === "multiple" && !reveal && <p className="text-xs text-ink-3">可选择多个答案</p>}
        {shown.map((o, i) => {
          const isChosen = chosen.includes(o.id);
          const isCorrect = correct.includes(o.id);
          const state = reveal ? (isCorrect ? (isChosen ? "right" : "missed") : isChosen ? "wrong" : "neutral") : isChosen ? "selected" : "neutral";
          return (
            <button
              key={o.id}
              data-flip={o.id}
              type="button"
              role={q.type === "single" ? "radio" : "checkbox"}
              aria-checked={isChosen}
              disabled={disabled || !!reveal}
              onClick={() =>
                onChange(
                  q.type === "single"
                    ? { kind: "single", choice: o.id }
                    : { kind: "multiple", choices: isChosen ? chosen.filter((c) => c !== o.id) : [...chosen, o.id] },
                )
              }
              className={clsx("relative flex w-full items-center gap-3.5 overflow-hidden rounded-2xl px-5 py-3.5 text-left disabled:cursor-default", tone(state, reveal?.celebrate))}
            >
              <span
                className={clsx(
                  "flex size-7 shrink-0 items-center justify-center text-meta font-semibold transition-colors",
                  q.type === "single" ? "rounded-full" : "rounded-lg",
                  state === "selected" ? "bg-pine text-on-pine" : state === "right" || state === "missed" ? "bg-good text-on-pine" : state === "wrong" ? "bg-again text-white" : "bg-paper-2 text-ink-2",
                )}
                aria-hidden="true"
              >
                {optionLetter(i)}
              </span>
              <span className="min-w-0 flex-1 text-body">
                <Markdown className="prose-option">{o.md}</Markdown>
              </span>
              {reveal && (isCorrect || isChosen) && (
                <span className={clsx("inline-flex shrink-0 items-center gap-1 text-xs font-medium", isCorrect ? "text-good" : "text-again")}>
                  {isCorrect ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}
                  {isCorrect ? (isChosen ? "正确" : "正确答案") : "你的选择"}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {reveal && correct.length > 0 && (
        <p className="mt-3 text-sm text-ink-2">
          正确答案：<span className="font-semibold text-good">{shown.flatMap((o, i) => (correct.includes(o.id) ? [optionLetter(i)] : [])).join("、")}</span>
          {reordered && <span className="text-ink-3"> · 选项已恢复为原始顺序，字母与解析一致</span>}
        </p>
      )}
    </div>
  );
}

/** The code a 代码输出题 asks about, highlighted like any code block. */
export function OutputSnippet({ snippet }: { snippet: Pick<OutputKey, "language" | "code"> }) {
  return (
    <div className="min-w-0" aria-label="代码">
      <Markdown>{"````" + snippet.language + "\n" + snippet.code + "\n````"}</Markdown>
    </div>
  );
}
