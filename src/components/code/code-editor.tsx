"use client";

import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";
import type { CodingLanguage } from "@/lib/question-types";
import type { EditorHandle } from "./codemirror-setup";

/**
 * Code editor with highlighting, bracket matching and completion. The editor library loads after
 * the page; until then (or if it cannot load, e.g. offline) a plain text area keeps the code
 * editable.
 */
export function CodeEditor({
  id,
  value,
  onChange,
  language,
  readOnly = false,
  placeholder,
  ariaLabel = "代码",
  onSubmit,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  language: CodingLanguage;
  readOnly?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  /** Ctrl/⌘ + Enter. */
  onSubmit?: () => void;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  const latest = useRef({ onChange, onSubmit, value, language, readOnly });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    latest.current = { onChange, onSubmit, value, language, readOnly };
  });

  useEffect(() => {
    let cancelled = false;
    let handle: EditorHandle | null = null;
    import("./codemirror-setup")
      .then(({ createEditor }) => {
        if (cancelled || !host.current) return;
        const now = latest.current;
        return createEditor(host.current, {
          value: now.value,
          language: now.language,
          readOnly: now.readOnly,
          placeholder,
          ariaLabel,
          onChange: (v) => latest.current.onChange(v),
          onSubmit: () => latest.current.onSubmit?.(),
        }).then((h) => {
          if (cancelled) return h.destroy();
          handle = h;
          editor.current = h;
          setReady(true);
        });
      })
      .catch(() => {
        /* the text area stays in place */
      });
    return () => {
      cancelled = true;
      handle?.destroy();
      editor.current = null;
    };
  }, [placeholder, ariaLabel]);

  useEffect(() => editor.current?.setValue(value), [value, ready]);
  useEffect(() => void editor.current?.setLanguage(language), [language, ready]);
  useEffect(() => editor.current?.setReadOnly(readOnly), [readOnly, ready]);

  return (
    <div className={clsx("relative min-h-64", className)} data-language={language}>
      <div ref={host} id={ready ? id : undefined} className={clsx("h-full", !ready && "hidden")} />
      {!ready && (
        <textarea
          id={id}
          aria-label={ariaLabel}
          value={value}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onSubmit?.();
            }
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={14}
          placeholder={placeholder}
          className="block h-full min-h-64 w-full resize-none bg-transparent py-3 pr-4 pl-12 font-mono text-meta leading-[1.65] text-[#e6ebe7] outline-none placeholder:text-white/55"
        />
      )}
    </div>
  );
}
