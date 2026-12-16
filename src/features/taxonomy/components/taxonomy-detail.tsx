import { ArrowRight, BookOpen, ChevronRight, FileQuestion, FolderTree } from "lucide-react";
import Link from "next/link";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { Badge, RatingBadge } from "@/components/ui/badge";
import { BackLink } from "@/components/ui/back-link";
import { PracticeFilteredButton } from "@/features/questions/components/practice-filtered-button";
import { mdToPlain } from "@/lib/plain-text";
import { TYPE_LABEL } from "@/lib/question-types";
import { RATING_LABEL } from "@/lib/review/scheduler";
import type { TaxonomyDetail } from "../service";
import { TaxonomyDetailActions } from "./taxonomy-detail-actions";
import type { TaxonomyItem } from "./taxonomy-controls";
import { TAXONOMY_KIND_LABEL as KIND_LABEL, TOPIC_DEPTH_MAX } from "@/lib/taxonomy";

/** A topic's or tag's page: settings, mastery, and its questions and knowledge with links to all of them. */
export function TaxonomyDetailView({ detail, items }: { detail: TaxonomyDetail; items: TaxonomyItem[] }) {
  const { kind } = detail;
  const label = KIND_LABEL[kind];
  const self = items.find((i) => i.id === detail.id) ?? { ...detail };
  const canNest = kind === "topic" && detail.ancestors.length < TOPIC_DEPTH_MAX - 1;
  const m = detail.mastery;
  const total = detail.questionCount;
  const segments = [
    { key: "good", label: RATING_LABEL.good, n: m.good, cls: "bg-rate-3" },
    { key: "hard", label: RATING_LABEL.hard, n: m.hard, cls: "bg-rate-2" },
    { key: "again", label: RATING_LABEL.again, n: m.again, cls: "bg-rate-1" },
    { key: "new", label: "未练习", n: m.new, cls: "bg-line-strong" },
  ];
  return (
    <div>
      <BackLink href={kind === "topic" ? "/manage/topics" : "/manage/tags"}>{label}</BackLink>
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="上级专题" className="mb-2 flex flex-wrap items-center gap-1 text-meta font-medium tracking-wide text-ink-3">
            {label}
            {detail.ancestors.map((a) => (
              <span key={a.id} className="inline-flex items-center gap-1">
                <ChevronRight className="size-3.5" aria-hidden="true" />
                <Link href={`/manage/topics/${a.id}`} className="hover:text-pine">
                  {a.name}
                </Link>
              </span>
            ))}
          </nav>
          <h1 className="min-w-0">
            <TaxonomyLabel kind={kind} name={detail.name} color={detail.color} size="lg" className="text-lg!" />
          </h1>
          {detail.description ? (
            <p className="mt-3 max-w-2xl text-body whitespace-pre-line text-ink-2">{detail.description}</p>
          ) : (
            <p className="mt-3 text-sm text-ink-3">还没有说明。可以在「编辑」中补充范围、复习重点等。</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {total > 0 && <PracticeFilteredButton params={{ [kind]: detail.id }} filtered label={`练习这个${label}`} />}
          <TaxonomyDetailActions kind={kind} item={self} items={items} canNest={canNest} />
        </div>
      </header>

      {kind === "topic" && (detail.children.length > 0 || detail.ancestors.length < TOPIC_DEPTH_MAX - 1) && (
        <section aria-labelledby="taxonomy-children" className="mb-8">
          <h2 id="taxonomy-children" className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
            <FolderTree className="size-4 text-ink-3" aria-hidden="true" />
            子专题
            {detail.children.length > 0 && <span className="tabular text-ink-3">{detail.children.length}</span>}
          </h2>
          {detail.children.length ? (
            <ul className="flex flex-wrap gap-2">
              {detail.children.map((c) => (
                <li key={c.id}>
                  <Link href={`/manage/topics/${c.id}`} className="inline-flex items-center gap-2 rounded-full transition-opacity hover:opacity-80">
                    <TaxonomyLabel kind="topic" name={c.name} color={c.color} />
                    <span className="tabular text-xs text-ink-3">{c.questionCount} 题</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">没有子专题。可以在「更多操作 → 新建子专题」中细分，例如把「前端」分成「React」「CSS」。</p>
          )}
        </section>
      )}

      <section aria-label="掌握情况" className="mb-10 rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">掌握情况</h2>
          <span className="tabular text-sm text-ink-3">
            {total} 道题 · {detail.knowledgeCount} 条知识点{detail.children.length ? "（含子专题）" : ""}
          </span>
        </div>
        {total > 0 ? (
          <>
            <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={segments.map((s) => `${s.label} ${s.n}`).join("，")}>
              {segments.filter((s) => s.n > 0).map((s) => (
                <span key={s.key} className={s.cls} style={{ flexGrow: s.n }} />
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-meta text-ink-2">
              {segments.map((s) => (
                <li key={s.key} className="flex items-center gap-1.5">
                  <span className={`size-2 rounded-full ${s.cls}`} aria-hidden="true" />
                  {s.label} <span className="tabular font-medium text-ink">{s.n}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-3">还没有题目使用这个{label}{detail.children.length ? "或它的子专题" : ""}。</p>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="taxonomy-questions" className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="taxonomy-questions" className="flex items-center gap-2 text-base font-semibold">
              <FileQuestion className="size-4 text-ink-3" aria-hidden="true" />
              题目
            </h2>
            {total > 0 && (
              <Link href={`/questions?${kind}=${detail.id}`} className="inline-flex items-center gap-1 text-sm text-pine hover:underline">
                在题库中查看全部 {total} 道
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
          {detail.questions.length ? (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {detail.questions.map((q) => (
                <li key={q.id}>
                  <Link href={`/questions/${q.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{mdToPlain(q.prompt, 120)}</span>
                    {q.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[q.type]}</Badge>}
                    <RatingBadge rating={q.lastRating} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">没有题目</p>
          )}
        </section>

        <section aria-labelledby="taxonomy-knowledge" className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="taxonomy-knowledge" className="flex items-center gap-2 text-base font-semibold">
              <BookOpen className="size-4 text-ink-3" aria-hidden="true" />
              知识点
            </h2>
            {detail.knowledgeCount > 0 && (
              <Link href={`/knowledge?${kind}=${detail.id}`} className="inline-flex items-center gap-1 text-sm text-pine hover:underline">
                查看全部 {detail.knowledgeCount} 条
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
          {detail.knowledge.length ? (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {detail.knowledge.map((k) => (
                <li key={k.id}>
                  <Link href={`/knowledge/${k.id}`} className="block px-4 py-3 hover:bg-surface-2">
                    <span className="block truncate text-sm font-medium">{k.title}</span>
                    {k.summary && <span className="mt-0.5 block truncate text-meta text-ink-3">{mdToPlain(k.summary, 120)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">没有知识点</p>
          )}
        </section>
      </div>
    </div>
  );
}
