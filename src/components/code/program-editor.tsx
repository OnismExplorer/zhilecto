"use client";

import { useRef } from "react";
import { Select } from "@/components/ui/select";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import type { CodingLanguage } from "@/lib/question-types";
import { CodeEditor } from "./code-editor";

/**
 * A helper program (reference solution, data generator) with its language. Code already written
 * in another language is kept while the languages are switched; `starter` gives a language its first code.
 */
export function ProgramEditor({
  id,
  label,
  note,
  value,
  languages,
  onChange,
  starter,
  readOnly,
  onRun,
  className = "max-h-[40vh] min-h-48 overflow-auto",
}: {
  id: string;
  /** Names the language picker (`…语言`) and the editor (`…代码`). */
  label: string;
  note: string;
  value: { language: CodingLanguage; code: string };
  languages: readonly CodingLanguage[];
  onChange: (value: { language: CodingLanguage; code: string }) => void;
  starter: (language: CodingLanguage) => string;
  readOnly?: boolean;
  onRun?: () => void;
  className?: string;
}) {
  const kept = useRef(new Map<CodingLanguage, string>());
  return (
    <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg shadow-soft">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/8 px-2 py-1.5">
        <Select
          aria-label={`${label}语言`}
          value={value.language}
          disabled={readOnly}
          onChange={(e) => {
            const next = e.target.value as CodingLanguage;
            kept.current.set(value.language, value.code);
            onChange({ language: next, code: kept.current.get(next) ?? starter(next) });
          }}
          className="zl-field-code h-8! w-36! rounded-lg! px-2.5! text-meta!"
        >
          {languages.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_LABEL[l]}
            </option>
          ))}
        </Select>
        <span className="min-w-0 flex-1 truncate text-xs text-white/45" title={note}>
          {note}
        </span>
      </div>
      <CodeEditor id={id} ariaLabel={`${label}代码`} value={value.code} onChange={(code) => onChange({ ...value, code })} language={value.language} readOnly={readOnly} onSubmit={onRun} className={className} />
    </div>
  );
}
