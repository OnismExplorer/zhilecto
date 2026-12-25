"use client";

import { clsx } from "clsx";
import { MessageCircleQuestion, Sparkles, TextCursorInput } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Portal, useAnchoredPosition, useDismiss } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { aiSplitAction } from "@/features/ai/actions";
import { createQuestionAction } from "@/features/questions/actions";
import { buildCloze, CLOZE_MAX, matchKey, pieceToMd, sentenceAround, tokenize, type Token } from "@/lib/cloze";
import { blockOf, findKeys, headingAbove, piecesOf, snapToFormulas } from "@/lib/dom-pieces";
import { usePresence } from "@/lib/motion/presence";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";

/** Where the text stands: the new question gets its topic, tags and links. */
export type PickSource = { title: string; topic: string; tags: string[]; knowledgeIds: string[] };
type Picked = { tokens: Token[]; hidden: number[]; md: string; heading: string };
type Kind = "blank" | "essay";

/** Reads the current selection when it lies inside `root`, outside fields and drawings. */
function selectionIn(root: HTMLElement): Range | null {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const range = s.getRangeAt(0);
  const el = range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  if (!el || !root.contains(el) || el.closest("svg, textarea, input, [contenteditable]")) return null;
  // Only running text: titles of sections, buttons and notes around it are not part of the content.
  if (!el.closest(".prose-zl") && !el.querySelector(".prose-zl")) return null;
  return range.toString().trim().length > 1 ? range : null;
}

function read(range: Range, root: HTMLElement): Picked {
  const picked = snapToFormulas(range);
  const pieces = piecesOf(picked);
  const md = pieces.map(pieceToMdKeepingCode).join("").replace(/\n{3,}/g, "\n\n").trim();
  const block = blockOf(picked.startContainer, root);
  let before: Token[] = [];
  let after: Token[] = [];
  if (block !== root && block.contains(picked.endContainer)) {
    const head = document.createRange();
    head.selectNodeContents(block);
    head.setEnd(picked.startContainer, picked.startOffset);
    const tail = document.createRange();
    tail.selectNodeContents(block);
    tail.setStart(picked.endContainer, picked.endOffset);
    [before, after] = [tokenize(piecesOf(head)), tokenize(piecesOf(tail))];
  }
  return { ...sentenceAround(before, tokenize(pieces), after), md, heading: headingAbove(picked.startContainer, root) };
}
/** A code block of the selection is already written as one. */
const pieceToMdKeepingCode = (p: Parameters<typeof pieceToMd>[0]) =>
  p.kind === "text" ? p.text.split(/(\n```\n[\s\S]*?\n```\n)/).map((part, i) => (i % 2 ? `\n${part}` : pieceToMd({ kind: "text", text: part.replace(/\n+/g, "\n\n") }))).join("") : pieceToMd(p);

/**
 * 划线出题: selecting text inside offers to make it a fill-in or a question and answer (or to let
 * the AI ask). `marks` are sentences that already have a fill-in (see clozeKey); they are underlined.
 */
export function PickText({ source, ai = false, marks, children, className }: { source: PickSource; ai?: boolean; marks?: string[]; children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const [task, setTask] = useState<{ picked: Picked; kind: Kind; n: number } | null>(null);
  const [shown, setShown] = useState(false);
  const [made, setMade] = useState<string[]>([]);
  // The selection is what the bar stands at.
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => range.current!.getBoundingClientRect() } as HTMLElement }), []);
  const { mounted, state } = usePresence(open, 140);
  const [coarse, setCoarse] = useState(false);
  // On touch screens the system's own bar (copy, look up) comes above the selection.
  useAnchoredPosition(anchor, bar, mounted, { placement: coarse ? "bottom" : "top", offset: coarse ? 14 : 8 });
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, useMemo(() => [root, bar], []));
  const router = useRouter();
  const toast = useToast();
  const [asking, ask] = useTransition();

  useEffect(() => {
    let pressed = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      if (pressed) return;
      timer = setTimeout(() => {
        const found = root.current && selectionIn(root.current);
        if (!found) return setOpen(false);
        range.current = found.cloneRange();
        const length = found.toString().length;
        setLong(length >= 20);
        setCoarse(window.matchMedia("(pointer: coarse)").matches);
        setOpen(length <= 5000);
      }, 180);
    };
    const down = (e: PointerEvent) => (pressed = e.pointerType === "mouse");
    const up = () => {
      pressed = false;
      check();
    };
    document.addEventListener("selectionchange", check);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", check);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, []);

  // The CSS Custom Highlight API marks text without touching what React rendered.
  const keys = useMemo(() => [...new Set([...(marks ?? []), ...made])], [marks, made]);
  useEffect(() => {
    const el = root.current;
    if (!el || !keys.length || typeof Highlight === "undefined" || !CSS.highlights) return;
    const paint = () => CSS.highlights.set("zl-carded", new Highlight(...findKeys(el, keys)));
    paint();
    const mo = new MutationObserver(paint);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      CSS.highlights.delete("zl-carded");
    };
  }, [keys]);

  const start = (kind: Kind) => {
    if (!range.current || !root.current) return;
    const picked = read(range.current, root.current);
    setOpen(false);
    window.getSelection()?.removeAllRanges();
    setTask((t) => ({ picked, kind, n: (t?.n ?? 0) + 1 }));
    setShown(true);
  };
  const askAi = () =>
    ask(async () => {
      if (!range.current || !root.current) return;
      const { md } = read(range.current, root.current);
      const res = await callAction(() => aiSplitAction({ text: md, topic: source.topic, types: ["essay", "blank", "single"] }));
      setOpen(false);
      if (res.ok) toast({ tone: "success", title: `AI 出了 ${res.data.count} 道题`, description: "在「待确认草稿」里修改并确认后加入题库。", action: { label: "去看看", onClick: () => router.push(`/manage/ai#draft-${res.data.draftId}`) }, duration: 8000 });
      else toast({ tone: "error", title: res.message });
    });

  const button = "zl-press flex h-9 items-center gap-1.5 rounded-lg px-3 text-meta font-medium whitespace-nowrap text-ink hover:bg-wash-2 disabled:opacity-50 pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:text-pine";
  return (
    <div ref={root} className={className}>
      {children}
      {mounted && (
        <Portal>
          <div ref={bar} data-state={state} role="toolbar" aria-label="用选中的文字出题" className="zl-overlay zl-popover fixed z-[60] flex p-1" onPointerDown={(e) => e.preventDefault()}>
            <button type="button" className={button} onClick={() => start("blank")}>
              <TextCursorInput aria-hidden="true" />
              挖空
            </button>
            <button type="button" className={button} onClick={() => start("essay")}>
              <MessageCircleQuestion aria-hidden="true" />
              做成问答
            </button>
            {ai && long && (
              <button type="button" className={button} onClick={askAi} disabled={asking}>
                <Sparkles aria-hidden="true" className={clsx(asking && "animate-pulse")} />
                {asking ? "正在出题…" : "AI 出题"}
              </button>
            )}
          </div>
        </Portal>
      )}
      {task && <CardDialog key={task.n} open={shown} onClose={() => setShown(false)} picked={task.picked} kind={task.kind} source={source} onMade={(key) => key && setMade((m) => [...m, key])} />}
    </div>
  );
}

function CardDialog({ open, onClose, picked, kind: initial, source, onMade }: { open: boolean; onClose: () => void; picked: Picked; kind: Kind; source: PickSource; onMade: (key: string) => void }) {
  const router = useRouter();
  const toast = useToast();
  const { tokens } = picked;
  const canBlank = tokens.some((t) => t.word) && tokens.reduce((n, t) => n + t.text.length, 0) <= CLOZE_MAX;
  const [kind, setKind] = useState<Kind>(canBlank ? initial : "essay");
  const [hidden, setHidden] = useState<number[]>(picked.hidden);
  /** Answers changed by hand, by the blank they belong to. */
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState(picked.md);
  const [error, setError] = useState<string | null>(null);
  const [saving, save] = useTransition();
  const cloze = useMemo(() => buildCloze(tokens, hidden), [tokens, hidden]);
  const answers = cloze.blanks.map((b) => ({ key: b[0] ?? "", value: edited[b[0] ?? ""] ?? b.join(" | ") }));
  const toggle = (i: number) => {
    setError(null);
    setHidden((h) => (h.includes(i) ? h.filter((x) => x !== i) : [...h, i].sort((a, b) => a - b)));
  };

  const submit = () =>
    save(async () => {
      setError(null);
      if (kind === "blank" && !hidden.length) return setError("点一下句子里要记住的词，把它挖空。");
      if (kind === "essay" && !prompt.trim()) return setError("写一个问题，选中的文字就是答案。");
      const blanks = answers.map((a) => a.value.split("|").map((s) => s.trim()).filter(Boolean));
      const res = await callAction(() =>
        createQuestionAction({
          ...(kind === "blank" ? { type: "blank", prompt: cloze.prompt, answerKey: { blanks, ordered: true, caseSensitive: false }, answerMd: cloze.full } : { type: "essay", prompt, answerMd: answer }),
          topic: source.topic,
          tags: source.tags,
          knowledgeIds: source.knowledgeIds,
          sourceNote: `划线自「${source.title}」`.slice(0, LIMITS.sourceNoteMax),
        }),
      );
      if (!res.ok) return setError(res.message);
      if (kind === "blank") onMade(matchKey(cloze.full));
      onClose();
      toast({ tone: "success", title: kind === "blank" ? "填空题已加入题库" : "问答题已加入题库", description: "会作为新题出现在今日练习中。", action: { label: "查看", onClick: () => router.push(`/questions/${res.data.id}`) } });
    });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!saving}
      title="划线出题"
      description={source.knowledgeIds.length ? `专题、标签与「${source.title}」相同，并自动关联。` : "专题、标签与原题相同。"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            加入题库
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <Segmented
          aria-label="题型"
          full
          value={kind}
          onChange={(k) => {
            setKind(k);
            setError(null);
          }}
          options={[
            { value: "blank", label: "填空", icon: <TextCursorInput />, disabled: !canBlank },
            { value: "essay", label: "问答", icon: <MessageCircleQuestion /> },
          ]}
        />
        {kind === "blank" ? (
          <>
            <div>
              <p id="cloze-hint" className="mb-2 text-meta text-ink-3">
                点要记住的词，把它挖空；再点一次恢复。挨着的词合成一个空。
              </p>
              <div role="group" aria-labelledby="cloze-hint" className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-body leading-[2.4]">
                {tokens.map((t, i) => {
                  const shown = t.kind === "math" ? <Markdown className="inline-block [&_p]:inline">{`$${t.text}$`}</Markdown> : t.kind === "code" ? <code className="font-mono text-[0.9em]">{t.text}</code> : t.text;
                  if (!t.word) return <span key={i}>{shown}</span>;
                  const on = hidden.includes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(i)}
                      className={clsx(
                        "zl-press rounded-md px-0.5 py-1 transition-colors",
                        on ? "bg-pine-soft font-medium text-pine shadow-[inset_0_-2px_0_var(--pine)]" : "underline decoration-line-strong decoration-dotted underline-offset-4 hover:bg-wash-2",
                      )}
                    >
                      {shown}
                    </button>
                  );
                })}
              </div>
            </div>
            {answers.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {answers.map((a, i) => (
                  <Field key={a.key + i} label={`空 ${i + 1} 的答案`} htmlFor={`cloze-${i}`} hint={i === 0 ? "多种写法用 | 分开" : undefined}>
                    <Input id={`cloze-${i}`} value={a.value} onChange={(e) => setEdited((m) => ({ ...m, [a.key]: e.target.value }))} />
                  </Field>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <Field label="问题" htmlFor="pick-prompt" required>
              <Textarea id="pick-prompt" data-autofocus rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={LIMITS.promptMax} showCount={false} placeholder={picked.heading ? `例如：说说${picked.heading}` : "想让自己回答什么？"} />
            </Field>
            <Field label="答案" htmlFor="pick-answer">
              <MarkdownEditor id="pick-answer" value={answer} onChange={setAnswer} rows={4} images={false} />
            </Field>
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Dialog>
  );
}
