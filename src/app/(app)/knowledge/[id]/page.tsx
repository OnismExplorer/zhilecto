import type { Metadata } from "next";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { ArrowLeft, ClipboardCheck, ExternalLink, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { mdToPlain } from "@/lib/plain-text";
import { notFound } from "next/navigation";
import { z } from "zod";
import { extractHeadings, Markdown } from "@/components/markdown";
import { SpeakButton } from "@/components/speech/speak-button";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { TrashButton, TrashedNotice } from "@/features/trash/components/trash-actions";
import { countRevisions } from "@/features/revisions/service";
import { formatDateTime } from "@/lib/time";
import { KnowledgeArchiveButton } from "@/features/knowledge/components/knowledge-actions";
import { StarButton } from "@/components/content/star-button";
import { aiEnabled } from "@/features/ai/client";
import { FindPassage } from "@/components/content/find-passage";
import { PickText } from "@/features/questions/components/pick-text";
import { clozeMarks, getKnowledge, knowledgeBacklinks, markKnowledgeViewed } from "@/features/knowledge/service";
import { getProfile } from "@/features/practice/service";
import { ViewTransition } from "react";
import { NAV_BACK } from "@/lib/motion/nav";

export const metadata: Metadata = { title: "知识点" };

export default async function KnowledgeDetailPage({ params, searchParams }: PageProps<"/knowledge/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const k = await getKnowledge(tx, id);
    if (!k) return null;
    // Reading records "recently viewed" only; it never creates a review record.
    await markKnowledgeViewed(tx, id);
    const [profile, backlinks, revisions, marks] = await Promise.all([getProfile(tx, user.id), knowledgeBacklinks(tx, id), countRevisions(tx, "knowledge", id), clozeMarks(tx, id)]);
    return { k, marks, now: tx.now, tz: profile.timezone, backlinks, revisions };
  });
  if (!data) notFound();
  const { k, now, tz, backlinks, revisions, marks } = data;
  const toc = extractHeadings(k.bodyMd);

  return (
    <div>
      <Link href="/knowledge" transitionTypes={NAV_BACK} className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        知识库
      </Link>
      {sp.created === "1" && <Alert tone="success" className="mb-6">知识点已保存。</Alert>}
      {sp.saved === "1" && <Alert tone="success" className="mb-6">修改已保存并同步。</Alert>}
      {k.deletedAt && <TrashedNotice kind="knowledge" id={k.id} deletedAt={k.deletedAt} now={now} />}
      {k.archivedAt && !k.deletedAt && (
        <Alert tone="warning" className="mb-6" title="这条知识点已归档">
          已从知识库列表中隐藏；关联题目的历史不受影响。
        </Alert>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_220px]">
        <article className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <TaxonomyLabel kind="topic" name={k.topicName ?? "未分类"} color={k.topicColor} href={k.topicId ? `/manage/topics/${k.topicId}` : undefined} />
            {k.tags.map((t) => (
              <TaxonomyLabel key={t.id} kind="tag" name={t.name} color={t.color} href={`/manage/tags/${t.id}`} />
            ))}
          </div>
          <ViewTransition name={`knowledge-title-${k.id}`} share="zl-morph" default="none">
            <h1 className="text-display font-semibold leading-tight tracking-tight sm:text-hero">{k.title}</h1>
          </ViewTransition>
          {k.summary && (
            <p className="mt-4 border-l-[3px] border-jade pl-4 text-lead leading-relaxed text-ink-2">{k.summary}</p>
          )}
          {!k.deletedAt && <div className="mt-5 flex flex-wrap gap-2">
            {k.questions.length > 0 && !k.archivedAt && (
              <>
                <PracticeTheseButton questionIds={k.questions.map((q) => q.id).slice(0, 100)} label={`练习关联题目 ${k.questions.length}`} variant="primary" />
                <Link href={`/exams/new?knowledge=${k.id}`} className={buttonClass("secondary")}>
                  <ClipboardCheck className="size-4" aria-hidden="true" />
                  考这个知识点
                </Link>
              </>
            )}
            <Link href={`/knowledge/${k.id}/edit`} className={buttonClass("secondary")}>
              <Pencil className="size-4" aria-hidden="true" />
              编辑
            </Link>
            <StarButton kind="knowledge" id={k.id} starred={!!k.starredAt} />
            <SpeakButton text={[k.title, k.summary, k.bodyMd].filter(Boolean).join("\n\n")} label="朗读正文" className="min-h-11" />
            <KnowledgeArchiveButton knowledgeId={k.id} archived={!!k.archivedAt} />
            <TrashButton kind="knowledge" id={k.id} back="/knowledge" />
          </div>}

          <div className="reading-measure mt-10">
            <FindPassage />
            {k.deletedAt ? (
              <Markdown>{k.bodyMd}</Markdown>
            ) : (
              <PickText source={{ title: k.title, topic: k.topicName ?? "", tags: k.tags.map((t) => t.name), knowledgeIds: [k.id] }} ai={await aiEnabled(user.id)} marks={marks}>
                <Markdown>{k.bodyMd}</Markdown>
              </PickText>
            )}
          </div>

          <section className="mt-14 border-t border-line pt-8">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">关联题目</h2>
              <Link href={`/questions/new?knowledge=${k.id}`} className={buttonClass("ghost", "sm")}>
                <Plus className="size-4" aria-hidden="true" />
                为此新增题目
              </Link>
            </div>
            {k.questions.length === 0 ? (
              <p className="text-sm text-ink-3">还没有关联题目。在正文里选中一句话，就能直接把它变成一道题。</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {k.questions.map((q) => (
                  <li key={q.id}>
                    <Link href={`/questions/${q.id}`} className="block min-h-12 px-4 py-3 text-body hover:bg-surface-2">
                      <span className="line-clamp-2">{mdToPlain(q.prompt, 240)}</span>
                      {q.archived && <span className="text-xs text-ink-3">（已归档）</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {(k.sourceUrl || k.sourceNote) && (
            <p className="mt-8 text-sm text-ink-3">
              来源：
              {k.sourceUrl && (
                <a href={k.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-pine hover:underline">
                  {new URL(k.sourceUrl).hostname}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              )}
              {k.sourceUrl && k.sourceNote && " · "}
              {k.sourceNote}
            </p>
          )}
          {backlinks.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 font-semibold">被这些知识点引用</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {backlinks.map((b) => (
                  <li key={b.id}>
                    <Link href={`/knowledge/${b.id}`} data-spotlight className="zl-press block rounded-2xl border border-line bg-surface px-4 py-3 hover:border-pine/30">
                      <span className="block truncate font-medium">{b.title}</span>
                      {b.summary && <span className="mt-0.5 block truncate text-xs text-ink-3">{b.summary}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="mt-6 text-xs text-ink-3">
            更新于 {formatDateTime(k.updatedAt, tz)}
            {revisions > 0 && (
              <>
                {" · "}
                <Link href={`/knowledge/${k.id}/history`} className="text-pine hover:underline">
                  历史版本（{revisions}）
                </Link>
              </>
            )}
          </p>
        </article>

        {toc.length > 1 && (
          <aside className="hidden lg:block">
            <nav className="sticky top-12" aria-label="目录">
              <h2 className="mb-3 text-xs font-semibold tracking-widest text-ink-3">目录</h2>
              <ul className="space-y-1 border-l border-line text-sm">
                {toc.map((h, i) => (
                  <li key={`${h.id}-${i}`}>
                    <a href={`#${h.id}`} className={`-ml-px block border-l border-transparent py-1 text-ink-3 hover:border-pine hover:text-ink ${h.level === 3 ? "pl-6" : "pl-3"}`}>
                      {h.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        )}
      </div>
    </div>
  );
}
