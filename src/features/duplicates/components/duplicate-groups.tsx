"use client";

import { clsx } from "clsx";
import { Check, ExternalLink, NotebookPen, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { TYPE_LABEL } from "@/lib/question-types";
import { mdToPlain } from "@/lib/plain-text";
import { callAction } from "@/lib/result";
import { markDistinctAction, mergeQuestionsAction } from "../actions";
import type { DuplicateGroup, DuplicateItem } from "../service";

const DIFFICULTY = { easy: "简单", medium: "中等", hard: "困难" } as const;

/** One group side by side (stacked on phones): keep one and merge the rest into it, or say they differ. */
export function DuplicateGroupCard({ group, index, ago, picked = false }: { group: DuplicateGroup; index: number; /** Question id → "3 天前复习". */ ago: Record<string, string>; /** Chosen by hand in the question list. */ picked?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const { items } = group;
  const ids = items.map((i) => i.id);
  const pair = items.length === 2;

  const merge = async (keep: DuplicateItem) => {
    const ok = await confirm({
      title: pair ? "把另一道合并到这道？" : `把其余 ${items.length - 1} 道合并到这道？`,
      description: (
        <>
          <span className="line-clamp-2 font-medium text-ink">保留：{mdToPlain(keep.prompt, 80)}</span>
          <span className="mt-2 block">复习记录、错题次数、笔记、标签和关联的知识点会并入这道题；它空着的答案、要点等用另一道的内容补上。</span>
          <span className="mt-2 block">其余题目移到回收站，30 天内可以恢复，但已并入的记录不会退回。</span>
        </>
      ),
      confirmText: "合并",
    });
    if (!ok) return;
    start(async () => {
      const res = await callAction(() => mergeQuestionsAction({ keep: keep.id, others: ids.filter((id) => id !== keep.id) }));
      if (!res.ok) return void toast({ tone: "error", title: "没有合并", description: res.message });
      toast({ tone: "success", title: `已合并 ${res.data.merged + 1} 道题`, description: "其余题目在回收站保留 30 天。", action: picked ? undefined : { label: "查看", onClick: () => router.push(`/questions/${keep.id}`) } });
      if (picked) router.replace(`/questions/${keep.id}`);
      else router.refresh();
    });
  };
  const differ = (one?: string) =>
    start(async () => {
      const res = await callAction(() => markDistinctAction({ ids, one }));
      if (!res.ok) return void toast({ tone: "error", title: "没有保存", description: res.message });
      toast({ tone: "success", title: "已记住，不再提示" });
      if (picked) router.push("/manage/duplicates");
      else router.refresh();
    });

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft sm:p-5" aria-label={`第 ${index + 1} 组`} aria-busy={pending || undefined}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          {items.length} 道题
          {group.score !== null && <Badge tone="outline">{group.score >= 0.999 ? "问法几乎一样" : `相似度 ${Math.round(group.score * 100)}%`}</Badge>}
        </h2>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => differ()}>
          {pair ? "不是重复" : "都不是重复"}
        </Button>
      </div>
      <ul className={clsx("grid gap-3 md:grid-cols-2", items.length % 3 === 0 && "@5xl/page:grid-cols-3")}>
        {items.map((q) => {
          const facts = [
            q.reviewCount ? `复习 ${q.reviewCount} 次` : "没有复习过",
            ago[q.id],
            q.wrongCount > 0 && `答错 ${q.wrongCount} 次`,
          ].filter(Boolean);
          return (
            <li key={q.id} className={clsx("flex min-w-0 flex-col rounded-xl border p-4", q.id === group.suggested ? "border-pine/40 bg-pine-soft/30" : "border-line bg-paper-2/30")}>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                <Badge>{TYPE_LABEL[q.type]}</Badge>
                <TaxonomyLabel kind="topic" name={q.topicName ?? "未分类"} color={q.topicColor} />
                <span>{DIFFICULTY[q.difficulty]}</span>
                {q.fromBank && <span>· 来自题库</span>}
                {q.archived && <span>· 已归档</span>}
                {q.starred && <Star className="size-3.5 fill-hard text-hard" aria-label="已收藏" />}
                {q.hasNote && <NotebookPen className="size-3.5" aria-label="有笔记" />}
                {q.id === group.suggested && (
                  <Badge tone="pine" className="ml-auto">
                    建议保留
                  </Badge>
                )}
              </div>
              <p className="mt-2.5 line-clamp-4 font-medium leading-relaxed break-words">{mdToPlain(q.prompt, 300)}</p>
              {q.options && q.options.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-sm text-ink-2">
                  {q.options.slice(0, 5).map((o) => (
                    <li key={o.id} className="truncate">
                      · {mdToPlain(o.md, 80)}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 line-clamp-4 text-sm leading-relaxed break-words text-ink-3">{q.answer || "（还没有答案）"}</p>
              <p className="mt-auto pt-3 text-xs text-ink-3">{facts.join(" · ")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" variant={q.id === group.suggested ? "primary" : "secondary"} disabled={pending} onClick={() => void merge(q)}>
                  {q.id === group.suggested && <Check className="size-4" aria-hidden="true" />}
                  保留这道
                </Button>
                <a href={`/questions/${q.id}`} target="_blank" className="zl-press inline-flex h-9 items-center gap-1 rounded-lg px-2 text-sm text-ink-3 hover:text-ink max-lg:h-11">
                  查看
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
                {!pair && (
                  <Button size="sm" variant="ghost" className="ml-auto" disabled={pending} onClick={() => differ(q.id)}>
                    这道不是
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
