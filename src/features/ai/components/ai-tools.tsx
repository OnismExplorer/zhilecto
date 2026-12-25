"use client";

import { Scissors, Tags } from "lucide-react";
import { Checkbox } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { takeMaterial } from "@/lib/ai-material";
import { callAction } from "@/lib/result";
import { aiClassifyAction, aiSplitAction } from "../actions";

export function AiTools({ unclassified, topics }: { unclassified: number; topics: string[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  // Text sent here from an imported document.
  useEffect(() => {
    const handed = takeMaterial();
    if (handed) queueMicrotask(() => setText(handed));
  }, []);
  const [topic, setTopic] = useState("");
  const [types, setTypes] = useState<string[]>(["essay"]);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"split" | "classify" | null>(null);

  const done = (label: string, res: Awaited<ReturnType<typeof callAction<{ draftId: string; count: number }>>>) => {
    if (res.ok) {
      setMsg({ tone: "success", text: `${label}已生成 ${res.data.count} 条，请在下方草稿中检查后确认。` });
      router.refresh();
    } else {
      setErrors(res.fieldErrors ?? {});
      setMsg({ tone: "error", text: res.message });
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Scissors className="size-4 text-pine" aria-hidden="true" />
          拆题
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">粘贴一段面经、笔记或文章，拆成带要点和答案的题目草稿。</p>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setMsg(null);
            setErrors({});
            setWhich("split");
            start(async () => done("拆题", await callAction(() => aiSplitAction({ text, topic, types }))));
          }}
        >
          <Field label="材料" htmlFor="ai-text" hint={`${text.length.toLocaleString()} / 20,000 字`} error={errors.text}>
            <Textarea id="ai-text" rows={8} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)} placeholder="例如：一面问了 HTTP 缓存，追问 ETag 和 Last-Modified 的区别……" />
          </Field>
          <Field label="专题（可选）" htmlFor="ai-topic">
            <SuggestInput id="ai-topic" value={topic} maxLength={50} onChange={setTopic} suggestions={topics} />
          </Field>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">生成的题型</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {(
                [
                  ["essay", "问答题"],
                  ["single", "单选题"],
                  ["multiple", "多选题"],
                  ["judge", "判断题"],
                  ["blank", "填空题"],
                ] as const
              ).map(([v, l]) => (
                <Checkbox
                  key={v}
                  checked={types.includes(v)}
                  onChange={(on) => setTypes((t) => (on ? [...t, v] : t.length > 1 ? t.filter((x) => x !== v) : t))}
                  label={l}
                />
              ))}
            </div>
          </fieldset>
          <Button type="submit" variant="primary" loading={pending && which === "split"} disabled={pending}>
            生成题目草稿
          </Button>
        </form>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Tags className="size-4 text-pine" aria-hidden="true" />
          自动分类
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">
          为未分类的题目建议专题与标签（一次最多 30 道）。当前未分类 <span className="tabular font-medium text-ink">{unclassified}</span> 道。
        </p>
        <Button
          variant="secondary"
          disabled={!unclassified || pending}
          loading={pending && which === "classify"}
          onClick={() => {
            setMsg(null);
            setWhich("classify");
            start(async () => done("分类建议", await callAction(() => aiClassifyAction({}))));
          }}
        >
          生成分类建议
        </Button>
        <p className="mt-6 text-xs leading-relaxed text-ink-3">「追问」在题目详情页使用：AI 会扮演面试官，针对那道题提出由浅入深的追问。</p>
      </section>
      {msg && (
        <Alert tone={msg.tone} className="lg:col-span-2">
          {msg.text}
        </Alert>
      )}
    </div>
  );
}
