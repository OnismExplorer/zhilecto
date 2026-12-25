"use client";

import { BookmarkPlus, BookOpen, Check, Library, MessageCircleQuestion, RotateCcw, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Highlight } from "@/components/content/highlight";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { citations } from "@/lib/passages";
import { callAction } from "@/lib/result";
import type { AskAnswer } from "../ask";
import { askLibraryAction, saveAnswerAction } from "../actions";

type Turn = { question: string; answer: AskAnswer | null; saved?: string };
/** The conversation stays in this tab (also after opening a source and coming back). */
const store = (userId: string) => `zl_ask_${userId}`;
const KEPT = 20;

export function AskLibrary({ userId, initial, starters }: { userId: string; initial: string; starters: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const last = useRef<HTMLLIElement>(null);
  const started = useRef<string | null>(null);

  const keep = (next: Turn[]) => {
    setTurns(next);
    try {
      const done = next.filter((t) => t.answer).slice(-KEPT);
      if (done.length) sessionStorage.setItem(store(userId), JSON.stringify(done));
      else sessionStorage.removeItem(store(userId));
    } catch {
      // Private mode: the conversation lasts as long as the page.
    }
  };

  async function ask(question: string, before: Turn[]) {
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setBusy(true);
    setError(null);
    setText("");
    setTurns([...before, { question: q, answer: null }]);
    requestAnimationFrame(() => last.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    const history = before.slice(-3).flatMap((t) => (t.answer ? [{ question: t.question, answer: t.answer.answerMd.slice(0, 8000) }] : []));
    const res = await callAction(() => askLibraryAction({ question: q, history }));
    setBusy(false);
    if (res.ok) return keep([...before, { question: q, answer: res.data }]);
    // The question goes back into the field, to be sent again.
    setTurns(before);
    setText(q);
    setError(res.message);
  }

  const begin = useEffectEvent((asked: string) => {
    let before = turns;
    if (!loaded) {
      try {
        before = (JSON.parse(sessionStorage.getItem(store(userId)) ?? "[]") as Turn[]).filter((t) => t.question && t.answer);
      } catch {
        // Unreadable: start anew.
      }
      setTurns(before);
      setLoaded(true);
    }
    if (!asked) return;
    // Asked from the search box: once, not again when the page is reloaded or come back to.
    router.replace("/ask", { scroll: false });
    void ask(asked, before);
  });
  useEffect(() => {
    if (started.current === initial) return;
    started.current = initial;
    begin(initial.trim());
  }, [initial]);

  async function save(i: number) {
    const t = turns[i];
    if (!t.answer) return;
    setSaving(i);
    const res = await callAction(() => saveAnswerAction({ question: t.question, answerMd: t.answer!.answerMd, sources: t.answer!.sources.map(({ kind, id, title }) => ({ kind, id, title })) }));
    setSaving(null);
    if (!res.ok) return toast({ tone: "error", title: "没有保存", description: res.message });
    keep(turns.map((x, k) => (k === i ? { ...x, saved: res.data.id } : x)));
    toast({ tone: "success", title: "已存为知识点", action: { label: "去看看", onClick: () => router.push(`/knowledge/${res.data.id}`) } });
  }

  return (
    <div className="mx-auto max-w-3xl">
      {loaded && turns.length === 0 && (
        <EmptyState icon={<MessageCircleQuestion className="size-6" aria-hidden="true" />} title="问问自己记过的东西" actions={starters.map((s) => (
          <Button key={s} variant="secondary" size="sm" disabled={busy} onClick={() => void ask(s, turns)}>
            {s}
          </Button>
        ))}>
          例如「我笔记里怎么讲 TCP 挥手的？」。答案只来自你的知识点和题目，没记过的会直接说没有。
        </EmptyState>
      )}
      <ol className="space-y-10" aria-live="polite">
        {turns.map((t, i) => (
          <li key={i} ref={i === turns.length - 1 ? last : undefined} className="scroll-mt-20 space-y-4 md:scroll-mt-6">
            <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-md border border-line bg-surface px-4 py-3 text-body leading-relaxed whitespace-pre-wrap text-ink-2">{t.question}</div>
            {t.answer ? (
              <Answer turn={t} index={i} saving={saving === i} onSave={() => void save(i)} />
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-3" role="status">
                <span className="zl-typing flex gap-1" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                正在翻你的资料…
              </p>
            )}
          </li>
        ))}
      </ol>
      <form
        data-action-bar=""
        className="sticky bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-20 mt-8 md:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text, turns);
        }}
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <div className="zl-popover flex items-end gap-2 rounded-2xl bg-[color-mix(in_oklab,var(--surface)_97%,transparent)]! p-2">
          {turns.length > 0 && (
            <Button type="button" variant="ghost" disabled={busy} aria-label="开始新的对话" title="开始新的对话" onClick={() => keep([])} className="px-3!">
              <RotateCcw className="size-4" aria-hidden="true" />
            </Button>
          )}
          <label htmlFor="ask-text" className="sr-only">
            问题
          </label>
          <div className="min-w-0 flex-1">
            <Textarea
              id="ask-text"
              rows={1}
              showCount={false}
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends (not while an input method is composing); Shift + Enter is a new line.
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }}
              placeholder={turns.length ? "接着问" : "问一个问题"}
              className="max-h-40!"
            />
          </div>
          <Button type="submit" variant="primary" loading={busy} disabled={text.trim().length < 2} aria-label="提问">
            {!busy && <Send className="size-4" aria-hidden="true" />}
            <span className="max-sm:hidden">提问</span>
          </Button>
        </div>
      </form>
    </div>
  );
}

function Answer({ turn, index, saving, onSave }: { turn: Turn; index: number; saving: boolean; onSave: () => void }) {
  const router = useRouter();
  const { sources, terms, answerMd } = turn.answer!;
  const md = citations(answerMd, sources.length, (n) => `[${n}](#source-${index}-${n})`).md;
  return (
    <div className="space-y-4">
      <div
        className="zl-cites rounded-2xl rounded-tl-md border border-pine/20 bg-surface px-4 py-3.5 shadow-soft sm:px-5"
        onClick={(e) => {
          // A citation opens its source; with a modifier key the browser does what it does.
          const n = /#source-\d+-(\d+)$/.exec((e.target as Element).closest("a")?.getAttribute("href") ?? "")?.[1];
          if (!n || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          router.push(sources[Number(n) - 1].href);
        }}
      >
        <Markdown>{md}</Markdown>
      </div>
      {sources.length > 0 && (
        <section aria-label="出处">
          <h3 className="mb-2 text-xs font-medium text-ink-3">出处</h3>
          <ol className="grid gap-2 sm:grid-cols-2">
            {sources.map((s, i) => {
              const Icon = s.kind === "knowledge" ? BookOpen : Library;
              return (
                <li key={i} id={`source-${index}-${i + 1}`}>
                  <Link href={s.href} data-spotlight className="zl-press flex h-full gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3 hover:border-pine/30">
                    <span className="tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-pine-soft text-2xs font-semibold text-pine">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                        <Icon className="size-3.5 shrink-0 text-ink-3" aria-label={s.kind === "knowledge" ? "知识点" : "题目"} />
                        <span className="truncate">{s.title}</span>
                      </span>
                      {s.heading && <span className="mt-0.5 block truncate text-xs text-ink-2">{s.heading}</span>}
                      <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-3">
                        <Highlight text={s.excerpt} terms={terms} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {turn.answer!.found &&
        (turn.saved ? (
          <Link href={`/knowledge/${turn.saved}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-pine hover:underline">
            <Check className="size-4" aria-hidden="true" />
            已存为知识点
          </Link>
        ) : (
          <Button size="sm" variant="ghost" loading={saving} onClick={onSave} className="-ml-2">
            {!saving && <BookmarkPlus className="size-4" aria-hidden="true" />}
            存为知识点
          </Button>
        ))}
    </div>
  );
}
