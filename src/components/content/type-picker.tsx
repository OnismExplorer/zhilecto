"use client";

import { Smartphone } from "lucide-react";
import { ToggleChip } from "@/components/ui/choice";
import { useEffect, useState } from "react";
import { prefersNoCoding, QUESTION_TYPES, TYPE_LABEL, type QuestionType } from "@/lib/question-types";

/** Default selection: every type, without coding on phones. */
export function defaultTypes(): QuestionType[] {
  return prefersNoCoding() ? QUESTION_TYPES.filter((t) => t !== "coding") : [...QUESTION_TYPES];
}

/** Picks question types once mounted (device detection needs the browser). */
export function useTypeSelection() {
  const [types, setTypes] = useState<QuestionType[]>([...QUESTION_TYPES]);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setMobile(prefersNoCoding());
      setTypes(defaultTypes());
    }, 0);
    return () => clearTimeout(t);
  }, []);
  return { types, setTypes, mobile };
}

/** Multi-select chips for question types, with a hint for coding on mobile devices. */
export function TypePicker({
  value,
  onChange,
  mobile,
  counts,
  legend = "题型",
}: {
  value: QuestionType[];
  onChange: (t: QuestionType[]) => void;
  mobile: boolean;
  /** Optional number of available questions per type. */
  counts?: Partial<Record<QuestionType, number>>;
  legend?: string;
}) {
  const all = value.length === QUESTION_TYPES.length;
  const toggle = (t: QuestionType) => {
    const next = value.includes(t) ? value.filter((x) => x !== t) : QUESTION_TYPES.filter((x) => x === t || value.includes(x));
    if (next.length) onChange(next);
  };
  return (
    <fieldset>
      <legend className="mb-2.5 flex w-full items-center justify-between text-sm font-medium text-ink">
        {legend}
        <button type="button" onClick={() => onChange(all ? [QUESTION_TYPES[0]] : [...QUESTION_TYPES])} className="zl-hit -my-2 rounded-md px-1 py-2 text-xs font-normal text-pine hover:underline">
          {all ? "只选问答" : "全部题型"}
        </button>
      </legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label={legend}>
        {QUESTION_TYPES.map((t) => {
          const on = value.includes(t);
          const n = counts?.[t];
          return (
            // A type with no questions in scope stays selectable but fades, so it does not read as included.
            <ToggleChip key={t} pressed={on} onChange={() => toggle(t)} count={n} className={n === 0 ? "opacity-50" : undefined} title={n === 0 ? "当前范围内没有这类题目" : undefined}>
              {TYPE_LABEL[t]}
            </ToggleChip>
          );
        })}
      </div>
      {mobile && value.includes("coding") && (
        <p className="mt-2.5 flex items-start gap-1.5 text-meta text-hard" role="status">
          <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          检测到你正在使用移动设备，写代码可能不太方便，建议取消勾选“编程题”。
        </p>
      )}
      {mobile && !value.includes("coding") && <p className="mt-2.5 text-xs text-ink-3">已为移动设备默认排除编程题，需要时可重新勾选。</p>}
    </fieldset>
  );
}
