"use client";

import { clsx } from "clsx";
import { Checkbox, Segmented } from "@/components/ui/choice";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { acceptDraftAction, discardDraftAction } from "../actions";
import type { ClassifyPayload, FollowupPayload, SplitPayload } from "../schemas";
import { LIMITS } from "@/lib/validation/limits";

type Draft = {
  id: string;
  kind: "split" | "classify" | "followup";
  title: string;
  payload: SplitPayload | ClassifyPayload | FollowupPayload;
  model: string;
  createdAt: string;
  version: number;
};

type QType = "essay" | "single" | "multiple" | "judge" | "blank";
type QItem = {
  include: boolean;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  topic: string;
  tags: string;
  difficulty: string;
  sourceNote: string;
  type: QType;
  options: string[];
  correct: number[];
  judge: boolean | null;
  /** One entry per blank, alternatives separated by "|". */
  blanks: string[];
};
const TYPE_NAME: Record<QType, string> = { essay: "问答题", single: "单选题", multiple: "多选题", judge: "判断题", blank: "填空题" };

/** The edited draft as question input (objective types carry options and an answer key). */
function toQuestionInput(i: QItem) {
  const base = { prompt: i.prompt, keyPointsMd: i.keyPointsMd, answerMd: i.answerMd, topic: i.topic, tags: splitTags(i.tags), difficulty: i.difficulty, sourceNote: i.sourceNote, type: i.type };
  const ids = i.options.map((_, k) => String.fromCharCode(97 + k));
  switch (i.type) {
    case "single":
      return { ...base, options: i.options.map((md, k) => ({ id: ids[k], md })), answerKey: i.correct[0] !== undefined ? { correct: ids[i.correct[0]] } : null };
    case "multiple":
      return { ...base, options: i.options.map((md, k) => ({ id: ids[k], md })), answerKey: { correct: i.correct.map((c) => ids[c]) } };
    case "judge":
      return { ...base, answerKey: i.judge === null ? null : { correct: i.judge } };
    case "blank":
      return { ...base, answerKey: { blanks: i.blanks.map((b) => b.split("|").map((x) => x.trim()).filter(Boolean)), ordered: true, caseSensitive: false } };
    default:
      return base;
  }
}
type CItem = { include: boolean; id: string; prompt: string; topic: string; tags: string };

const KIND: Record<Draft["kind"], string> = { split: "拆题", classify: "分类", followup: "追问" };
const splitTags = (s: string) => s.split(/[,，|]/).map((t) => t.trim()).filter(Boolean).slice(0, 10);

function initialItems(d: Draft): QItem[] | CItem[] {
  if (d.kind === "split") {
    return (d.payload as SplitPayload).questions.map((q) => ({
      include: true,
      prompt: q.prompt,
      keyPointsMd: q.key_points_md,
      answerMd: q.answer_md,
      topic: q.topic,
      tags: q.tags.join(", "),
      difficulty: q.difficulty,
      sourceNote: d.title.startsWith("拍照录题") ? "拍照录题" : "AI 拆题",
      type: (q.type ?? "essay") as QType,
      options: q.options ?? [],
      correct: q.correct ?? [],
      judge: q.judge ?? null,
      blanks: (q.blanks ?? []).map((b) => b.join(" | ")),
    }));
  }
  if (d.kind === "followup") {
    const p = d.payload as FollowupPayload;
    return p.followups.map((f) => ({
      include: true,
      prompt: f.prompt,
      keyPointsMd: "",
      answerMd: f.answer_md,
      topic: p.topic ?? "",
      tags: "追问",
      difficulty: "medium",
      sourceNote: `AI 追问自：${(p.sourcePrompt ?? "").slice(0, 100)}`,
      type: "essay" as QType,
      options: [],
      correct: [],
      judge: null,
      blanks: [],
    }));
  }
  const p = d.payload as ClassifyPayload;
  return p.items.map((i) => ({ include: true, id: i.id, prompt: p.questions?.[i.id] ?? i.id, topic: i.topic, tags: i.tags.join(", ") }));
}

export type InboxDraft = Draft;

/** `onDone` is told once the draft was dealt with: how many questions were added, 0 when it was thrown away. */
export function DraftCard({ draft, onDone }: { draft: Draft; onDone?: (added: number) => void }) {
  const router = useRouter();
  const [items, setItems] = useState(() => initialItems(draft));
  const [open, setOpen] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<QItem & CItem>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)) as typeof list);
  const selected = items.filter((i) => i.include).length;

  const accept = () =>
    start(async () => {
      setMsg(null);
      const edited =
        draft.kind === "classify"
          ? (items as CItem[]).map((i) => ({ id: i.id, include: i.include, topic: i.topic, tags: splitTags(i.tags) }))
          : (items as QItem[]).map((i) => ({
              include: i.include,
              data: toQuestionInput(i),
            }));
      const res = await callAction(() => acceptDraftAction(draft.id, draft.version, edited));
      if (res.ok) {
        router.refresh();
        onDone?.(selected);
      } else setMsg(res.message + (res.fieldErrors ? `（${Object.values(res.fieldErrors)[0]}）` : ""));
    });

  return (
    <li id={`draft-${draft.id}`} className="overflow-hidden rounded-2xl border border-line bg-surface">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-2" aria-expanded={open}>
        <Badge tone="pine">{KIND[draft.kind]}</Badge>
        <span className="min-w-0 flex-1 truncate font-medium">{draft.title}</span>
        <span className="shrink-0 text-xs text-ink-3">{new Date(draft.createdAt).toLocaleString("zh-CN")}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-5 py-4">
          <p className="text-xs text-ink-3">由 {draft.model} 生成，可能有错误或遗漏。请逐条核对、修改，取消勾选不需要的条目。</p>
          <ol className="space-y-3">
            {items.map((it, i) => (
              <li key={i} className={clsx("rounded-xl border p-4", it.include ? "border-line-strong" : "border-line opacity-60")}>
                <Checkbox className="mb-2 font-medium" checked={it.include} onChange={(on) => set(i, { include: on })} label={draft.kind === "classify" ? "应用这条建议" : `第 ${i + 1} 题`} />
                {draft.kind === "classify" ? (
                  <div className="grid gap-2 sm:grid-cols-[1fr_160px_200px] sm:items-center">
                    <p className="text-sm text-ink-2">{(it as CItem).prompt}</p>
                    <Input aria-label="专题" value={it.topic} onChange={(e) => set(i, { topic: e.target.value })} />
                    <Input aria-label="标签" value={it.tags} onChange={(e) => set(i, { tags: e.target.value })} />
                  </div>
                ) : (
                  <div className="grid gap-2">
                    {(it as QItem).type !== "essay" && <span className="w-fit shrink-0 whitespace-nowrap rounded-md border border-line px-1.5 text-xs text-ink-3">{TYPE_NAME[(it as QItem).type]}</span>}
                    <Textarea aria-label="题干" rows={1} showCount={false} maxLength={LIMITS.promptMax} value={(it as QItem).prompt} onChange={(e) => set(i, { prompt: e.target.value })} />
                    <ObjectiveEditor item={it as QItem} onChange={(patch) => set(i, patch)} />
                    <Textarea aria-label="核心要点" rows={2} maxLength={LIMITS.markdownMax} value={(it as QItem).keyPointsMd} placeholder="核心要点（可选）" onChange={(e) => set(i, { keyPointsMd: e.target.value })} />
                    <Textarea aria-label={(it as QItem).type === "essay" ? "参考答案" : "解析"} maxLength={LIMITS.markdownMax} placeholder={(it as QItem).type === "essay" ? undefined : "解析（可选）"} rows={4} value={(it as QItem).answerMd} onChange={(e) => set(i, { answerMd: e.target.value })} />
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input aria-label="专题" value={it.topic} placeholder="专题" onChange={(e) => set(i, { topic: e.target.value })} />
                      <Input aria-label="标签" value={it.tags} placeholder="标签，逗号分隔" onChange={(e) => set(i, { tags: e.target.value })} />
                      <Select aria-label="难度" value={(it as QItem).difficulty} onChange={(e) => set(i, { difficulty: e.target.value })}>
                        <option value="easy">简单</option>
                        <option value="medium">中等</option>
                        <option value="hard">困难</option>
                      </Select>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {msg && <Alert tone="error">{msg}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" loading={pending} disabled={!selected} onClick={accept}>
              {draft.kind === "classify" ? `应用 ${selected} 条` : `加入题库（${selected} 道）`}
            </Button>
            <Button
              variant="danger-ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => discardDraftAction(draft.id, draft.version));
                  if (res.ok) {
                    router.refresh();
                    onDone?.(0);
                  } else setMsg(res.message);
                })
              }
            >
              丢弃
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function DraftInbox({ drafts }: { drafts: Draft[] }) {
  if (!drafts.length) return <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">没有待确认的草稿。</p>;
  return (
    <ul className="space-y-4">
      {drafts.map((d) => (
        <DraftCard key={`${d.id}:${d.version}`} draft={d} />
      ))}
    </ul>
  );
}

/** Options and answer of an objective draft, editable before it is added. */
function ObjectiveEditor({ item, onChange }: { item: QItem; onChange: (patch: Partial<QItem>) => void }) {
  if (item.type === "single" || item.type === "multiple") {
    return (
      <ol className="grid gap-1.5">
        {item.options.map((o, k) => (
          <li key={k} className="flex items-center gap-2">
            <Checkbox
              size="sm"
              checked={item.correct.includes(k)}
              aria-label={`选项 ${String.fromCharCode(65 + k)} 是正确答案`}
              onChange={(on) =>
                onChange({ correct: item.type === "single" ? (on ? [k] : []) : on ? [...item.correct, k].sort() : item.correct.filter((c) => c !== k) })
              }
            />
            <span className="w-4 text-xs text-ink-3">{String.fromCharCode(65 + k)}</span>
            <Input aria-label={`选项 ${String.fromCharCode(65 + k)}`} value={o} onChange={(e) => onChange({ options: item.options.map((x, j) => (j === k ? e.target.value : x)) })} className="h-9 text-sm" />
          </li>
        ))}
      </ol>
    );
  }
  if (item.type === "judge") {
    return (
      <Segmented
        size="sm"
        aria-label="判断答案"
        value={item.judge === null ? "" : String(item.judge)}
        onChange={(v) => onChange({ judge: v === "true" })}
        options={[
          { value: "true", label: "正确" },
          { value: "false", label: "错误" },
        ]}
      />
    );
  }
  if (item.type === "blank") {
    return (
      <div className="grid gap-1.5">
        {item.blanks.map((b, k) => (
          <Input key={k} aria-label={`第 ${k + 1} 空`} value={b} placeholder={`第 ${k + 1} 空（多种写法用 | 分隔）`} onChange={(e) => onChange({ blanks: item.blanks.map((x, j) => (j === k ? e.target.value : x)) })} className="h-9 text-sm" />
        ))}
      </div>
    );
  }
  return null;
}
