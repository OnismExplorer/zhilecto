"use client";

import { Equal, Plus, X } from "lucide-react";
import { Fragment, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useFlip } from "@/lib/motion/flip";
import { callAction } from "@/lib/result";
import { BUILTIN_SYNONYM_GROUPS, parseSynonyms, SYNONYM_LIMITS } from "@/lib/synonyms";
import { addSynonymsAction, removeSynonymsAction } from "../actions";

/** The account's own search synonyms: one box to add a group, each group with its remove button. */
export function SynonymSettings({ initial }: { initial: string[][] }) {
  const toast = useToast();
  const [groups, setGroups] = useState(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useFlip(list, groups.map((g) => g.join()).join("|"), { enter: true });

  async function add(e: FormEvent) {
    e.preventDefault();
    const words = parseSynonyms(text);
    const long = words.find((w) => w.length > SYNONYM_LIMITS.word);
    if (words.length < 2) return setError("至少写两个意思相同的词，用逗号隔开");
    if (long) return setError(`每个词最多 ${SYNONYM_LIMITS.word} 个字`);
    setBusy(true);
    const res = await callAction(() => addSynonymsAction(words));
    setBusy(false);
    if (!res.ok) return setError(Object.values(res.fieldErrors ?? {})[0] ?? res.message);
    setGroups(res.data);
    setText("");
    setError(null);
    input.current?.focus();
  }

  async function remove(words: string[]) {
    setBusy(true);
    const res = await callAction(() => removeSynonymsAction(words));
    setBusy(false);
    if (!res.ok) return toast({ tone: "error", title: res.message });
    setGroups(res.data);
    toast({
      tone: "success",
      title: "已删除这组同义词",
      action: {
        label: "撤销",
        onClick: async () => {
          const back = await callAction(() => addSynonymsAction(words));
          if (back.ok) setGroups(back.data);
          else toast({ tone: "error", title: back.message });
        },
      },
    });
  }

  return (
    <section id="synonyms" className="scroll-mt-20 rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="synonyms-heading">
      <h2 id="synonyms-heading" className="font-semibold">
        搜索同义词
      </h2>
      <p className="mt-1 mb-4 text-sm text-ink-3">
        搜其中一个词，也会找到写着其他词的内容。常见的中英文术语（如「event loop」和「事件循环」）已内置 {BUILTIN_SYNONYM_GROUPS} 组，这里添加你自己的。
      </p>
      <form onSubmit={add} noValidate>
        <div className="flex gap-2">
          <Input
            ref={input}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder="k8s, Kubernetes"
            aria-label="添加一组同义词，用逗号隔开"
            aria-invalid={!!error}
            aria-describedby={error ? "synonyms-error" : undefined}
            autoComplete="off"
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="secondary" loading={busy} className="shrink-0">
            <Plus className="size-4" aria-hidden="true" />
            添加
          </Button>
        </div>
        {error && <FieldError id="synonyms-error">{error}</FieldError>}
      </form>
      {groups.length > 0 && (
        <ul ref={list} aria-label="我的同义词" className="mt-4 flex flex-wrap gap-2">
          {groups.map((g) => (
            <li key={g.join()} data-flip={g.join()} className="flex max-w-full items-center gap-1 rounded-xl border border-line bg-surface-2 py-1 pr-1 pl-3 text-sm">
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-all">
                {g.map((w, i) => (
                  <Fragment key={w}>
                    {i > 0 && <Equal className="size-3 shrink-0 text-ink-3" aria-label="等于" />}
                    <span>{w}</span>
                  </Fragment>
                ))}
              </span>
              <button type="button" disabled={busy} onClick={() => remove(g)} aria-label={`删除：${g.join("、")}`} className="zl-press zl-hit flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 hover:text-ink">
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
