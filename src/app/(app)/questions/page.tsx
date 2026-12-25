import type { Metadata } from "next";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { Camera, FileUp, Library, Play, Plus, SearchX, Star } from "lucide-react";
import Link from "next/link";
import { RatingBadge, Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Highlight, MatchLine } from "@/components/content/highlight";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SynonymHint } from "@/features/search/components/synonym-hint";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { describeDue } from "@/lib/time";
import { LIMITS } from "@/lib/validation/limits";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { TYPE_LABEL } from "@/lib/question-types";
import { mdToPlain } from "@/lib/plain-text";
import { FilterBar } from "@/features/questions/components/filter-bar";
import { PracticeFilteredButton } from "@/features/questions/components/practice-filtered-button";
import { RowCheck, SelectAllCheck, SelectionProvider } from "@/components/content/selection";
import { BulkBar } from "@/features/library/components/bulk-bar";
import { parseQuestionFilters, questionFilterQuery } from "@/features/questions/filters";
import { listQuestions } from "@/features/questions/service";
import { getProfile } from "@/features/practice/service";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { nestedTopics } from "@/lib/taxonomy";
import { autoSyncOfficial } from "@/features/banks/service";
import { NAV_FORWARD } from "@/lib/motion/nav";

export const metadata: Metadata = { title: "题库" };

export default async function QuestionsPage({ searchParams }: PageProps<"/questions">) {
  const user = await requireUser();
  const raw = await searchParams;
  const f = parseQuestionFilters(raw);
  const { list, topics, tags, profile, now } = await withUser(user.id, async (tx) => {
    // Official banks the user joined bring their changes in before the list is read.
    await autoSyncOfficial(tx, user.id);
    const [list, topics, tags, profile] = await Promise.all([
      listQuestions(tx, f),
      listTopics(tx),
      listTags(tx),
      getProfile(tx, user.id),
    ]);
    return { list, topics, tags, profile, now: tx.now };
  });
  const filtered = !!(f.q || f.topic || f.tag || f.mastery || f.starred || f.plan || f.types || f.wrong || f.knowledge);
  const practiceParams = Object.fromEntries(
    Object.entries({ q: f.q, topic: f.topic?.join(","), tag: f.tag?.join(","), mastery: f.mastery?.join(","), starred: f.starred, plan: f.plan, types: f.types?.join(","), wrong: f.wrong, knowledge: f.knowledge }).filter(([, v]) => v) as [
      string,
      string,
    ][],
  );

  return (
    <div>
      <PageHeader
        title="题库"
        description={`${f.status === "archived" ? "已归档" : "共"} ${list.total} 道${filtered ? "（已筛选）" : ""}`}
        actions={
          <>
            {f.status === "active" && list.total > 0 && <PracticeFilteredButton params={practiceParams} filtered={filtered} />}
            <Link href="/questions/scan" className={buttonClass("secondary")}>
              <Camera className="size-4" aria-hidden="true" />
              拍照<span className="-ml-2 max-sm:sr-only">录题</span>
            </Link>
            <Link href="/questions/new" className={buttonClass("primary")}>
              <Plus className="size-4" aria-hidden="true" />
              新增题目
            </Link>
          </>
        }
      />
      <FilterBar
        topics={nestedTopics(topics).map((t) => ({ value: t.id, label: t.label }))}
        tags={tags.map((t) => ({ value: t.id, label: t.name }))}
      />
      <SynonymHint synonyms={list.synonyms} />
      {list.partial && (
        <Alert tone="info" className="mb-4">
          没有同时包含所有关键词（{list.terms.join("、")}）的题目，下面按匹配程度列出部分匹配的结果。
        </Alert>
      )}

      {list.items.length === 0 ? (
        filtered || f.status === "archived" ? (
          <EmptyState icon={<SearchX className="size-5" />} title={f.status === "archived" ? "没有已归档的题目" : "没有符合条件的题目"}>
            {f.status === "archived" ? "归档的题目不会进入新练习，可在这里恢复。" : "换个关键词，或清除筛选条件试试。"}
          </EmptyState>
        ) : (
          <EmptyState
            icon={<Library className="size-5" />}
            title="还没有题目"
            actions={
              <>
                <Link href="/questions/new" className={buttonClass("primary")}>
                  <Plus className="size-4" aria-hidden="true" />
                  新增题目
                </Link>
                <Link href="/manage/import" className={buttonClass("secondary")}>
                  <FileUp className="size-4" aria-hidden="true" />
                  批量导入
                </Link>
                <Link href="/try" className={buttonClass("ghost")}>
                  <Play className="size-4" aria-hidden="true" />
                  试练 1 道示例题
                </Link>
              </>
            }
          >
            把面经中的题目和你的总结录入进来，就可以开始每日复习。不确定练习怎么进行，可以先试练 1 道示例题（不会存进题库）。
          </EmptyState>
        )
      ) : (
        <SelectionProvider ids={list.items.map((q) => q.id)}>
        <div className="mb-2 flex items-center px-1">
          <SelectAllCheck />
        </div>
        <ul data-glide-list className="zl-tiles rounded-2xl border border-line bg-surface shadow-soft @5xl/page:grid-cols-2">
          {list.items.map((q, i) => (
            <li key={q.id} className="animate-reveal flex items-start" style={{ ["--i" as string]: Math.min(i, 10) }}>
              <span className="pt-[18px] pl-4 sm:pl-5">
                <RowCheck id={q.id} label={mdToPlain(q.prompt, 40)} />
              </span>
              <Link href={`/questions/${q.id}`} transitionTypes={NAV_FORWARD} className="group block min-w-0 flex-1 px-3 py-4 sm:px-4">
                <p className="line-clamp-2 text-body font-medium leading-relaxed text-ink group-hover:text-pine">
                  {q.starredAt && <Star className="mr-1.5 mb-0.5 inline size-3.5 fill-hard text-hard" aria-label="已收藏" />}
                  <Highlight text={mdToPlain(q.prompt, 300)} terms={list.marks} />
                </p>
                {q.match && <MatchLine match={q.match} terms={list.marks} className="mt-1.5" />}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-3">
                  {q.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[q.type]}</Badge>}
                  <TaxonomyLabel kind="topic" name={q.topicName ?? "未分类"} color={q.topicColor} />
                  {q.tags.slice(0, 3).map((t) => (
                    <TaxonomyLabel key={t.id} kind="tag" name={t.name} color={t.color} />
                  ))}
                  {q.tags.length > 3 && <span>+{q.tags.length - 3}</span>}
                  <span className="mx-0.5 hidden h-3 w-px bg-line-strong sm:inline-block" aria-hidden="true" />
                  {q.dueAt ? (
                    <>
                      <RatingBadge rating={q.lastRating} />
                      <span className="tabular">下次复习：{describeDue(q.dueAt, now, profile.timezone)}</span>
                    </>
                  ) : (
                    <Badge tone="outline">新题</Badge>
                  )}
                  <span className="ml-auto hidden sm:inline">{DIFFICULTY_LABEL[q.difficulty]}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <BulkBar kind="question" archivedView={f.status === "archived"} topics={topics.map((t) => t.name)} tags={tags.map((t) => t.name)} />
        </SelectionProvider>
      )}
      <Pagination
        className="mt-8"
        page={f.page}
        total={list.total}
        pageSize={f.size}
        defaultPageSize={LIMITS.pageSize}
        pageSizeOptions={LIMITS.pageSizes}
        unit={"道"}
        link={{ path: "/questions", params: Object.fromEntries(new URLSearchParams(questionFilterQuery({ ...f, page: 1 }).slice(1))) }}
      />
    </div>
  );
}
