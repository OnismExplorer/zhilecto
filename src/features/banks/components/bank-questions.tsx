"use client";

import { clsx } from "clsx";
import { ChevronDown, Plus, Search } from "lucide-react";
import { Checkbox } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { TYPE_LABEL, type AnswerKey, type ChoiceOption, type QuestionType, repeatsBoard } from "@/lib/question-types";
import { TypeEditor } from "@/features/questions/components/type-editor";
import { EMPTY_QUESTION, typeFieldsFromData, typeFieldsToPayload, type QuestionFormValues } from "@/features/questions/form-values";
import { archiveBankQuestionAction, publishToBankAction, saveBankQuestionAction, searchMyQuestionsAction } from "../actions";
import { scrollArea } from "@/components/ui/scroll-area";
import { mdToPlain } from "@/lib/plain-text";
import { LIMITS } from "@/lib/validation/limits";

type Q = {
  id: string;
  type: QuestionType;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  pitfallsMd: string;
  difficulty: "easy" | "medium" | "hard";
  topicName: string;
  tagNames: string[];
  version: number;
  updatedAt: string;
  archivedAt: string | null;
  updatedByName: string | null;
};

const EMPTY = { prompt: "", keyPointsMd: "", answerMd: "", pitfallsMd: "", difficulty: "medium" as const, topicName: "", tagNames: [] as string[] };

function QuestionEditor({ bankId, initial, onDone }: { bankId: string; initial?: Q; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({ ...EMPTY, ...initial, tags: (initial?.tagNames ?? []).join(", ") });
  const [tv, setTv] = useState<QuestionFormValues>(() => ({ ...EMPTY_QUESTION, ...(initial ? typeFieldsFromData(initial.type, initial.options, initial.answerKey) : {}) }));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 rounded-xl border border-pine/20 bg-surface-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const { id: _id, version: _v, updatedAt: _u, archivedAt: _a, updatedByName: _n, tags, ...rest } = v as typeof v & Partial<Q>;
          const data = { ...rest, type: tv.type, ...typeFieldsToPayload(tv), tagNames: tags.split(/[,，|]/).map((t) => t.trim()).filter(Boolean).slice(0, 10) };
          const res = await callAction(() => saveBankQuestionAction(bankId, data, initial ? { id: initial.id, version: initial.version } : undefined));
          setFieldErrors(!res.ok && res.fieldErrors ? res.fieldErrors : {});
          if (!res.ok) return setError(res.message + (res.fieldErrors ? `（${Object.values(res.fieldErrors)[0]}）` : ""));
          onDone();
          router.refresh();
        });
      }}
    >
      <Field label="题干" htmlFor={`bq-p-${initial?.id ?? "new"}`}>
        <Textarea id={`bq-p-${initial?.id ?? "new"}`} rows={2} maxLength={LIMITS.promptMax} value={v.prompt} onChange={(e) => setV({ ...v, prompt: e.target.value })} />
      </Field>
      <TypeEditor values={tv} onChange={setTv} errors={fieldErrors} context={{ prompt: v.prompt, answerMd: v.answerMd }} />
      <Field label="核心要点" htmlFor={`bq-k-${initial?.id ?? "new"}`}>
        <MarkdownEditor id={`bq-k-${initial?.id ?? "new"}`} rows={3} value={v.keyPointsMd} onChange={(x) => setV({ ...v, keyPointsMd: x })} />
      </Field>
      <Field label={tv.type === "essay" ? "参考答案" : "解析（可选）"} htmlFor={`bq-a-${initial?.id ?? "new"}`}>
        <MarkdownEditor id={`bq-a-${initial?.id ?? "new"}`} rows={6} value={v.answerMd} onChange={(x) => setV({ ...v, answerMd: x })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input aria-label="专题" placeholder="专题" value={v.topicName} maxLength={50} onChange={(e) => setV({ ...v, topicName: e.target.value })} />
        <Input aria-label="标签" placeholder="标签，逗号分隔" value={v.tags} onChange={(e) => setV({ ...v, tags: e.target.value })} />
        <Select aria-label="难度" value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value as Q["difficulty"] })}>
          <option value="easy">简单</option>
          <option value="medium">中等</option>
          <option value="hard">困难</option>
        </Select>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={pending}>
          保存
        </Button>
        <Button variant="ghost" onClick={onDone}>
          取消
        </Button>
      </div>
    </form>
  );
}

function PublishPicker({ bankId, onDone }: { bankId: string; onDone: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; prompt: string; topicName: string | null }[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [searching, startSearch] = useTransition();
  // What was last searched for (null: nothing yet), so the result line can say what it found.
  const [searched, setSearched] = useState<string | null>(null);
  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface-2 p-4">
      <form
        role="search"
        aria-label="从我的题库查找"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startSearch(async () => {
            setMsg(null);
            const res = await callAction(() => searchMyQuestionsAction(q));
            if (!res.ok) return setMsg(res.message);
            setResults(res.data);
            setSearched(q.trim());
          });
        }}
      >
        <Input type="search" aria-label="搜索我的题库" placeholder="输入题干关键词，回车搜索" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="secondary" loading={searching}>
          {!searching && <Search className="size-4" aria-hidden="true" />}
          搜索
        </Button>
      </form>
      <p className="text-xs text-ink-3" role="status" aria-live="polite">
        {searching
          ? "正在搜索…"
          : searched === null
            ? "留空直接搜索会列出最近的题目。"
            : results.length
              ? `${searched ? `包含「${searched}」的` : "最近的"}题目 ${results.length} 道，勾选后添加`
              : searched
                ? `没有找到包含「${searched}」的题目，换个关键词试试`
                : "你的题库还没有题目"}
      </p>
      <ul className={clsx("max-h-72 space-y-1", scrollArea())}>
        {results.map((r) => (
          <li key={r.id}>
            <Checkbox
              className="rounded-lg px-2 py-1.5 hover:bg-surface"
              checked={picked.has(r.id)}
              onChange={(on) => {
                const next = new Set(picked);
                if (on) next.add(r.id);
                else next.delete(r.id);
                setPicked(next);
              }}
              label={<span className="line-clamp-2">{mdToPlain(r.prompt)}</span>}
              description={r.topicName ?? "未分类"}
            />
          </li>
        ))}
      </ul>
      {msg && <Alert tone="error">{msg}</Alert>}
      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={!picked.size}
          loading={pending}
          onClick={() =>
            start(async () => {
              const res = await callAction(() => publishToBankAction(bankId, [...picked]));
              if (!res.ok) return setMsg(res.message);
              onDone();
              router.refresh();
            })
          }
        >
          添加所选（{picked.size}）
        </Button>
        <Button variant="ghost" onClick={onDone}>
          取消
        </Button>
      </div>
      <p className="text-xs text-ink-3">只复制题目内容（不含你的学习记录和「我的回答」）。</p>
    </div>
  );
}

function QuestionRow({ bankId, q, canEdit }: { bankId: string; q: Q; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  if (editing) return <li className="py-3"><QuestionEditor bankId={bankId} initial={q} onDone={() => setEditing(false)} /></li>;
  return (
    <li className="py-3">
      <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <ChevronDown className={`mt-1 size-4 shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-relaxed">{mdToPlain(q.prompt, 600)}</span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            {q.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[q.type]}</Badge>}
            <Badge tone="pine">{q.topicName || "未分类"}</Badge>
            {q.tagNames.slice(0, 3).map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </span>
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-3 pl-6 animate-reveal">
          {q.type !== "essay" && <AnswerKeyView type={q.type} options={q.options} answerKey={q.answerKey} bankRef={bankId} />}
          {q.keyPointsMd.trim() && <Markdown bankRef={bankId}>{q.keyPointsMd}</Markdown>}
          {!repeatsBoard(q) && <Markdown bankRef={bankId}>{q.answerMd}</Markdown>}
          <p className="text-xs text-ink-3">
            {q.updatedByName && `${q.updatedByName} · `}更新于 {new Date(q.updatedAt).toLocaleString("zh-CN")}
          </p>
          {canEdit && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                编辑
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={pending}
                onClick={() => start(async () => void (await callAction(() => archiveBankQuestionAction(bankId, q.id, !q.archivedAt)), router.refresh()))}
              >
                {q.archivedAt ? "恢复" : "移出题库"}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function BankQuestions({ bankId, canEdit, questions, archived }: { bankId: string; canEdit: boolean; questions: Q[]; archived: Q[] }) {
  const [mode, setMode] = useState<"none" | "new" | "publish">("none");
  return (
    <section className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">题目（{questions.length}）</h2>
        {canEdit && mode === "none" && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMode("publish")}>
              从我的题库添加
            </Button>
            <Button size="sm" variant="primary" onClick={() => setMode("new")}>
              <Plus className="size-4" aria-hidden="true" />
              新题
            </Button>
          </div>
        )}
      </div>
      {mode === "new" && <QuestionEditor bankId={bankId} onDone={() => setMode("none")} />}
      {mode === "publish" && <PublishPicker bankId={bankId} onDone={() => setMode("none")} />}
      {questions.length === 0 && mode === "none" ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">
          {canEdit ? "还没有题目，可以新建，或从你的私人题库添加。" : "这个题库还没有题目。"}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface px-4 sm:px-5">
          {questions.map((q) => (
            <QuestionRow key={`${q.id}:${q.version}`} bankId={bankId} q={q} canEdit={canEdit} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <Disclosure className="mt-6" summaryClassName="text-sm text-ink-3" summary={<>已移出的题目（{archived.length}）</>}>
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface px-4 opacity-80 sm:px-5">
            {archived.map((q) => (
              <QuestionRow key={`${q.id}:${q.version}`} bankId={bankId} q={q} canEdit={canEdit} />
            ))}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
