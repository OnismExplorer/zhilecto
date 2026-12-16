"use client";

import { clsx } from "clsx";
import { NotebookPen, Pencil } from "lucide-react";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { saveQuestionNoteAction } from "@/features/questions/actions";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";

/**
 * My note on a question (understanding, the trap I fell into), editable in place. It is private,
 * separate from the reference answer and "我的回答", and shown wherever the answer is revealed.
 */
export function QuestionNote({ questionId, initial, onSaved, className }: { questionId: string; initial: string; onSaved?: (body: string) => void; className?: string }) {
  const toast = useToast();
  const [body, setBody] = useState(initial);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();

  function save() {
    if (draft === null) return;
    setError(null);
    start(async () => {
      const res = await callAction(() => saveQuestionNoteAction(questionId, draft));
      if (!res.ok) return setError(res.message);
      setBody(res.data.bodyMd);
      setDraft(null);
      onSaved?.(res.data.bodyMd);
      toast({ tone: "success", title: res.data.bodyMd ? "笔记已保存" : "笔记已删除" });
    });
  }

  if (draft !== null) {
    return (
      <section className={clsx("rounded-2xl border border-pine/25 bg-surface p-5 shadow-soft sm:p-6", className)} aria-label="我的笔记">
        <label htmlFor={`note-${questionId}`} className="mb-3 flex items-center gap-2 text-meta font-semibold tracking-wide text-pine">
          <NotebookPen className="size-4" aria-hidden="true" />
          我的笔记
        </label>
        <Textarea
          id={`note-${questionId}`}
          value={draft}
          maxLength={LIMITS.noteMax}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          placeholder="用自己的话写下理解、踩过的坑、记忆口诀……支持 Markdown"
          className="min-h-28 text-body"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className={clsx("text-xs", error ? "text-again" : "text-ink-3")} role="status">
            {error ?? "Ctrl / ⌘ + Enter 保存 · 只有你自己能看到"}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
              取消
            </Button>
            <Button size="sm" variant="primary" loading={saving} disabled={draft === body} onClick={save}>
              保存笔记
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (!body.trim()) {
    return (
      <button
        type="button"
        onClick={() => setDraft("")}
        className={clsx(
          "flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-sm text-ink-3 transition-colors hover:border-pine/40 hover:text-pine",
          className,
        )}
      >
        <NotebookPen className="size-4" aria-hidden="true" />
        写笔记：记下自己的理解或踩过的坑
      </button>
    );
  }

  return (
    <section className={clsx("group rounded-2xl border border-pine/15 bg-pine-soft/40 p-5 sm:p-6", className)} aria-label="我的笔记">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-meta font-semibold tracking-wide text-pine">
          <NotebookPen className="size-4" aria-hidden="true" />
          我的笔记
        </h2>
        <Button size="sm" variant="ghost" onClick={() => setDraft(body)} className="-my-1 h-8 px-2" aria-label="编辑笔记">
          <Pencil className="size-3.5" aria-hidden="true" />
          编辑
        </Button>
      </div>
      <Markdown>{body}</Markdown>
    </section>
  );
}
