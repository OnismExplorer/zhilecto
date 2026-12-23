import type { Metadata } from "next";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { RowCheck, SelectAllCheck, SelectionProvider } from "@/components/content/selection";
import { BulkBar } from "@/features/library/components/bulk-bar";
import { KnowledgeFilterPanel } from "@/features/knowledge/components/knowledge-filter-panel";
import { BookOpen, FileUp, Layers, Plus, SearchX, Star, Timer } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Highlight, MatchLine } from "@/components/content/highlight";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SynonymHint } from "@/features/search/components/synonym-hint";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { LIMITS } from "@/lib/validation/limits";
import { knowledgeFilterQuery, parseKnowledgeFilters } from "@/features/knowledge/filters";
import { listKnowledge } from "@/features/knowledge/service";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { nestedTopics, topicSubtreeIds } from "@/lib/taxonomy";
import { ViewTransition } from "react";
import { NAV_FORWARD } from "@/lib/motion/nav";

export const metadata: Metadata = { title: "知识库" };

export default async function KnowledgePage({ searchParams }: PageProps<"/knowledge">) {
  const user = await requireUser();
  const f = parseKnowledgeFilters(await searchParams);
  const { list, topics, tags } = await withUser(user.id, async (tx) => ({
    list: await listKnowledge(tx, f),
    topics: await listTopics(tx),
    tags: await listTags(tx),
  }));
  const filtered = !!(f.q || f.topic || f.tag || f.starred);
  const activeTopic = topics.find((t) => t.id === f.topic);

  return (
    <div>
      <PageHeader
        title="知识库"
        description={`${f.status === "archived" ? "已归档" : "共"} ${list.total} 条${filtered ? "（已筛选）" : ""}，每条包含一句话总结、正文与关联题目。`}
        actions={
          <>
            <Link href="/knowledge/review" className={buttonClass("secondary")}>
              <Layers className="size-4" aria-hidden="true" />
              卡片复习
            </Link>
            <Link href="/knowledge/quick" className={buttonClass("secondary")}>
              <Timer className="size-4" aria-hidden="true" />3 分钟速览
            </Link>
            <Link href="/manage/import?type=batch" className={buttonClass("ghost", "md", "max-sm:hidden")}>
              <FileUp className="size-4" aria-hidden="true" />
              导入
            </Link>
            <Link href="/knowledge/new" className={buttonClass("primary")}>
              <Plus className="size-4" aria-hidden="true" />
              新增知识点
            </Link>
          </>
        }
      />

      <KnowledgeFilterPanel
        filters={f}
        topics={nestedTopics(topics)
          .map((t) => ({ ...t, total: topicSubtreeIds(topics, t.id).reduce((n, id) => n + (topics.find((x) => x.id === id)?.knowledgeCount ?? 0), 0) }))
          .filter((t) => t.total > 0 || t.id === f.topic)
          .map((t) => ({ id: t.id, name: t.label, color: t.color, count: t.total }))}
        tags={tags.filter((t) => t.knowledgeCount > 0 || t.id === f.tag).map((t) => ({ id: t.id, name: t.name, color: t.color, count: t.knowledgeCount }))}
      />
      <SynonymHint synonyms={list.synonyms} />
      {list.partial && (
        <Alert tone="info" className="mb-4">
          没有同时包含所有关键词（{list.terms.join("、")}）的知识点，下面按匹配程度列出部分匹配的结果。
        </Alert>
      )}

      {list.items.length === 0 ? (
        filtered || f.status === "archived" ? (
          <EmptyState icon={<SearchX className="size-5" />} title={activeTopic ? `「${activeTopic.name}」下没有匹配的知识点` : "没有符合条件的知识点"} />
        ) : (
          <EmptyState
            icon={<BookOpen className="size-5" />}
            title="知识库还是空的"
            actions={
              <>
                <Link href="/knowledge/new" className={buttonClass("primary")}>
                  <Plus className="size-4" aria-hidden="true" />
                  新增知识点
                </Link>
                <Link href="/manage/import?type=markdown" className={buttonClass("secondary")}>
                  导入 Markdown
                </Link>
              </>
            }
          >
            把零散的理解整理成知识点，再与题目关联。练习时答不上来，可以就地查看。
          </EmptyState>
        )
      ) : (
        <SelectionProvider ids={list.items.map((k) => k.id)}>
        <div className="mb-2 flex items-center px-1">
          <SelectAllCheck unit="条" />
        </div>
        <ul className="zl-tiles rounded-2xl border border-line bg-surface shadow-soft sm:grid-cols-2 @7xl/page:grid-cols-3">
          {list.items.map((k) => (
            <li key={k.id} className="flex items-stretch">
              <span className="pt-[22px] pl-4 sm:pl-5">
                <RowCheck id={k.id} label={k.title} />
              </span>
              <Link href={`/knowledge/${k.id}`} transitionTypes={NAV_FORWARD} className="group flex min-w-0 flex-1 flex-col py-5 pr-5 pl-3 transition-colors hover:bg-surface-2">
                {/* Moves into the item's page as its heading (and back), see knowledge/[id]. A flex
                    item, so one box however the title wraps (a view transition needs one). */}
                <ViewTransition name={`knowledge-title-${k.id}`} share="zl-morph" default="none">
                  <span className="text-base font-semibold leading-snug group-hover:text-pine">
                    {k.starredAt && <Star className="mr-1.5 mb-0.5 inline size-3.5 fill-hard text-hard" aria-label="已收藏" />}
                    <Highlight text={k.title} terms={list.marks} />
                  </span>
                </ViewTransition>
                <span className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink-3">
                  {k.summary ? <Highlight text={k.summary} terms={list.marks} /> : "（未填写总结）"}
                </span>
                {k.match && <MatchLine match={k.match} terms={list.marks} className="mt-1.5" />}
                <span className="mt-auto flex items-center gap-2 pt-4 text-xs text-ink-3">
                  <TaxonomyLabel kind="topic" name={k.topicName ?? "未分类"} color={k.topicColor} />
                  {k.questionCount > 0 && <span>关联 {k.questionCount} 道题</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <BulkBar kind="knowledge" archivedView={f.status === "archived"} topics={topics.map((t) => t.name)} tags={tags.map((t) => t.name)} />
        </SelectionProvider>
      )}
      <Pagination
        className="mt-8"
        page={f.page}
        total={list.total}
        pageSize={f.size ?? LIMITS.pageSize}
        defaultPageSize={LIMITS.pageSize}
        pageSizeOptions={LIMITS.pageSizes}
        unit={"条"}
        link={{ path: "/knowledge", params: Object.fromEntries(new URLSearchParams(knowledgeFilterQuery({ ...f, page: 1 }).slice(1))) }}
      />
    </div>
  );
}
