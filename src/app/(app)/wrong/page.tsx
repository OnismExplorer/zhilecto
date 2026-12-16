import type { Metadata } from "next";
import { clsx } from "clsx";
import { ClipboardCheck, NotebookPen, PartyPopper } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { formatDateTime } from "@/lib/time";
import { mdToPlain } from "@/lib/plain-text";
import { getProfile } from "@/features/practice/service";
import { PracticeFilteredButton } from "@/features/questions/components/practice-filtered-button";
import { RemoveFromWrongBook } from "@/features/wrongbook/components/remove-button";
import { listWrongBook, RESOLVE_AFTER } from "@/features/wrongbook/service";

export const metadata: Metadata = { title: "错题本" };

export default async function WrongBookPage({ searchParams }: PageProps<"/wrong">) {
  const user = await requireUser();
  const sp = await searchParams;
  const resolved = sp.view === "resolved";
  const { entries, tz } = await withUser(user.id, async (tx) => {
    const [entries, profile] = await Promise.all([listWrongBook(tx, { resolved }), getProfile(tx, user.id)]);
    return { entries, tz: profile.timezone };
  });
  // Group by topic so weak areas stand out.
  const groups = new Map<string, { name: string; topicId: string | null; items: typeof entries }>();
  for (const e of entries) {
    const k = e.topicId ?? "none";
    if (!groups.has(k)) groups.set(k, { name: e.topicName ?? "未分类", topicId: e.topicId, items: [] });
    groups.get(k)!.items.push(e);
  }
  const sorted = [...groups.values()].sort((a, b) => b.items.length - a.items.length);

  return (
    <div>
      <PageHeader
        title="错题本"
        description={`答错或自评“不会”的题目会自动收进来；连续答对 ${RESOLVE_AFTER} 次后视为已掌握。`}
        actions={
          !resolved && entries.length > 0 ? (
            <>
              <PracticeFilteredButton params={{ wrong: "1" }} filtered label="练习错题" />
              <Link href="/exams/new?wrong=1" className={buttonClass("secondary")}>
                <ClipboardCheck className="size-4" aria-hidden="true" />
                错题考试
              </Link>
            </>
          ) : undefined
        }
      />
      <div className="mb-6 inline-flex items-center gap-1 rounded-xl bg-paper-2 p-1 text-sm" role="tablist">
        {[
          { v: "open", l: "待巩固", href: "/wrong" },
          { v: "resolved", l: "已掌握", href: "/wrong?view=resolved" },
        ].map((t) => {
          const on = (t.v === "resolved") === resolved;
          return (
            <Link key={t.v} href={t.href} role="tab" aria-selected={on} className={clsx("flex h-8 items-center rounded-lg px-3 transition-colors", on ? "bg-surface font-medium text-ink shadow-soft" : "text-ink-3 hover:text-ink")}>
              {t.l}
            </Link>
          );
        })}
      </div>

      {entries.length === 0 ? (
        <EmptyState
          icon={resolved ? <NotebookPen className="size-5" /> : <PartyPopper className="size-5" />}
          title={resolved ? "还没有已掌握的错题" : "错题本是空的"}
          actions={
            resolved ? undefined : (
              <>
                <Link href="/exams/new" className={buttonClass("primary")}>
                  做一次小测
                </Link>
                <Link href="/today" className={buttonClass("secondary")}>
                  开始今日复习
                </Link>
              </>
            )
          }
        >
          {resolved ? "错题连续答对后会出现在这里。" : "练习或考试中答错的题会自动收录，方便集中巩固。"}
        </EmptyState>
      ) : (
        /* Wide screens: the topics side by side, packed into two columns (a short topic beside a
           long one); each topic's questions stay in one column. */
        <div className="zl-masonry">
          {sorted.map((g) => (
            <section key={g.topicId ?? "none"} className="mb-8!">
              <h2 className="mb-3 flex items-center gap-2 text-meta font-semibold tracking-wide text-ink-3">
                <Link href={g.topicId ? `/questions?topic=${g.topicId}` : "/questions?topic=none"} className="hover:text-pine">
                  {g.name}
                </Link>
                <span className="tabular font-normal">{g.items.length}</span>
              </h2>
              <ul data-glide-list className="zl-tiles rounded-2xl border border-line bg-surface shadow-soft">
                {g.items.map((e) => (
                  <li key={e.questionId} className="flex items-center gap-2 pr-2">
                    <Link href={`/questions/${e.questionId}`} className="group min-w-0 flex-1 px-4 py-3.5 sm:px-5">
                      <p className="line-clamp-2 text-body font-medium leading-relaxed group-hover:text-pine">{mdToPlain(e.prompt)}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
                        <Badge tone="outline">{TYPE_LABEL[e.type as QuestionType]}</Badge>
                        <span className="tabular text-again">错 {e.wrongCount} 次</span>
                        {!resolved && (
                          <span className="inline-flex items-center gap-1" aria-label={`连续答对 ${e.correctStreak} / ${RESOLVE_AFTER}`}>
                            {Array.from({ length: RESOLVE_AFTER }, (_, i) => (
                              <span key={i} className={clsx("size-1.5 rounded-full", i < e.correctStreak ? "bg-good" : "bg-line-strong")} />
                            ))}
                          </span>
                        )}
                        <span>
                          {e.lastSource === "exam" ? "考试" : "练习"} · {formatDateTime(resolved && e.resolvedAt ? e.resolvedAt : e.lastWrongAt, tz)}
                        </span>
                      </div>
                    </Link>
                    {!resolved && <RemoveFromWrongBook questionId={e.questionId} />}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
