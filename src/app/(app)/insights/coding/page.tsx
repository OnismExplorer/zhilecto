import type { Metadata } from "next";
import { CodeXml } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { VERDICT_LABEL, VERDICTS, type Verdict } from "@/lib/coding-task";
import { withUser } from "@/lib/db";
import { aboutDuration, describeDuration } from "@/lib/duration";
import type { CodingLanguage } from "@/lib/question-types";
import { formatDateTime } from "@/lib/time";
import { codingQuestions, judgedSubmissions, MAX_SUBMISSIONS } from "@/features/insights/coding-service";
import { attempts, codingStats } from "@/features/insights/coding-stats";
import { CodingGroups } from "@/features/insights/components/coding-groups";
import { SubmissionFilters } from "@/features/insights/components/submission-filters";
import { SubmissionVerdict } from "@/features/practice/components/submission-history";
import { getProfile } from "@/features/practice/service";

export const metadata: Metadata = { title: "编程题统计" };

const RANGES = [
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
  { value: "all", label: "全部" },
] as const;
const SIZE = 20;
/** What each failure usually comes from. */
const ADVICE: Partial<Record<Verdict, string>> = {
  WA: "多半是边界或特殊数据：在练习页用「对拍」找出第一组出错的数据",
  TLE: "先按数据范围估算复杂度，再看循环和重复计算",
  RE: "检查数组越界、除以零、空输入和递归深度",
  CE: "提交前先运行一次样例",
  OLE: "检查死循环和多余的调试输出",
};
const languageName = (l: string) => LANGUAGE_LABEL[l as CodingLanguage] ?? (l || "未知语言");
const percent = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

export default async function CodingInsightsPage({ searchParams }: PageProps<"/insights/coding">) {
  const user = await requireUser();
  const sp = await searchParams;
  const range = z.enum(["30", "90", "all"]).catch("90").parse(sp.range);
  const verdict = z.enum(VERDICTS).optional().catch(undefined).parse(sp.verdict);
  const language = z.string().max(20).optional().catch(undefined).parse(sp.language) || undefined;
  const page = z.coerce.number().int().min(1).max(1000).catch(1).parse(sp.page);
  const { rows, questions, tz } = await withUser(user.id, async (tx) => {
    const since = range === "all" ? null : new Date(tx.now.getTime() - Number(range) * 86400_000);
    const [rows, questions, profile] = await Promise.all([judgedSubmissions(tx, since), codingQuestions(tx), getProfile(tx, user.id)]);
    return { rows: rows.filter((r) => questions.has(r.questionId)), questions, tz: profile.timezone };
  });
  const stats = codingStats(rows, questions, languageName);
  const { totals: t } = stats;
  const failed = stats.errors.reduce((n, e) => n + e.count, 0);
  const params: Record<string, string> = { range, ...(verdict ? { verdict } : {}), ...(language ? { language } : {}) };
  const list = rows.filter((r) => (!verdict || r.verdict === verdict) && (!language || r.language === language));
  const card = "min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6";

  return (
    <div>
      <BackLink href="/insights">学习概览</BackLink>
      <PageHeader title="编程题统计" description="练习里的每次提交，加上考试中判过的编程题。" />
      <NavTabs aria-label="统计范围" className="mb-6" tabs={RANGES.map((r) => ({ href: `/insights/coding?range=${r.value}`, label: r.label, active: r.value === range }))} />
      {!rows.length ? (
        <EmptyState
          icon={<CodeXml className="size-5" />}
          title={range === "all" ? "还没有提交过编程题" : "这段时间没有提交过编程题"}
          actions={
            <Link href="/questions?types=coding" className={buttonClass("secondary")}>
              去做编程题
            </Link>
          }
        >
          提交之后，这里会显示各语言、各专题的通过率、用时和常见错误。
        </EmptyState>
      ) : (
        <div className="space-y-8">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
            {[
              ["通过的题", `${t.solved} / ${t.tried}`, percent(t.solved / t.tried)],
              ["提交", `${t.submissions} 次`, `其中通过 ${t.accepted} 次`],
              ["一次通过率", percent(t.firstTry), t.attemptsToPass === null ? "还没有通过的题" : `平均 ${attempts(t.attemptsToPass)}通过`],
              ["通过用时", t.medianMs === null ? "—" : aboutDuration(t.medianMs), t.medianMs === null ? "新的提交会开始记录" : "中位数，从打开题目算起"],
            ].map(([label, value, hint], i) => (
              <div key={label} className="animate-reveal bg-surface px-4 py-3" style={{ ["--i" as string]: i }}>
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="tabular mt-0.5 text-lg font-semibold sm:text-xl">{value}</dd>
                <dd className="text-2xs text-ink-3">{hint}</dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="groups-title">
            <h2 id="groups-title" className="mb-1 font-semibold">
              通过率
            </h2>
            <p className="mb-3 text-xs text-ink-3">通过的题占做过的题；专题和标签按通过率从低到高排列。</p>
            <CodingGroups groups={stats} />
          </section>

          <div className="grid gap-6 @4xl/page:grid-cols-2 @4xl/page:items-start">
            <section className={card} aria-labelledby="errors-title">
              <h2 id="errors-title" className="mb-4 font-semibold">
                常见错误
              </h2>
              {failed ? (
                <ul className="space-y-4">
                  {stats.errors.map((e, i) => (
                    <li key={e.verdict}>
                      <Link href={`/insights/coding?range=${range}&verdict=${e.verdict}#recent`} className="group block text-sm">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="font-medium group-hover:text-pine">{VERDICT_LABEL[e.verdict]}</span>
                          <span className="tabular text-xs text-ink-3">
                            {e.count} 次 · {percent(e.count / failed)}
                          </span>
                        </span>
                        <span className="relative mt-1.5 block h-2 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
                          <span className="animate-grow absolute inset-y-0 left-0 origin-left rounded-full bg-pine" style={{ width: percent(e.count / failed), animationDelay: `${100 + i * 60}ms` }} />
                        </span>
                        <span className="mt-1.5 block text-xs text-ink-3">{ADVICE[e.verdict]}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-3">这段时间的提交全部通过。</p>
              )}
            </section>
            <section className={card} aria-labelledby="stuck-title">
              <h2 id="stuck-title" className="mb-1 font-semibold">
                错得最多的题
              </h2>
              <p className="mb-3 text-xs text-ink-3">至少错过两次；还没通过的在前。</p>
              {stats.stuck.length ? (
                <ul className="-mx-2 divide-y divide-line/70">
                  {stats.stuck.map((q) => (
                    <li key={q.id}>
                      <Link href={`/questions/${q.id}`} className="flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-surface-2">
                        <span className="min-w-0 flex-1 truncate">{q.title}</span>
                        <span className="tabular shrink-0 text-xs text-ink-3">错 {q.failed} 次</span>
                        <Badge tone={q.solved ? "pine" : "warning"}>{q.solved ? "已通过" : "未通过"}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-3">没有反复出错的题。</p>
              )}
            </section>
          </div>

          <section id="recent" aria-labelledby="recent-title" className="scroll-mt-20">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="recent-title" className="font-semibold">
                提交记录
              </h2>
              <SubmissionFilters
                params={params}
                verdicts={VERDICTS.map((v) => ({ value: v, label: VERDICT_LABEL[v] }))}
                languages={stats.languages.map((l) => ({ value: l.key, label: l.name }))}
              />
            </div>
            {list.length ? (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface" aria-label="提交记录">
                {list.slice((page - 1) * SIZE, page * SIZE).map((s) => (
                  <li key={s.id}>
                    <Link href={s.examId ? `/exams/${s.examId}` : `/questions/${s.questionId}/submissions`} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                      <span className="min-w-0 truncate font-medium">{questions.get(s.questionId)!.title}</span>
                      <SubmissionVerdict s={s} />
                      <span className="tabular text-xs text-ink-3 sm:min-w-56 sm:text-right">
                        {languageName(s.language)}
                        {s.examId ? " · 考试" : s.spentMs !== null ? ` · ${describeDuration(s.spentMs)}` : ""} · {formatDateTime(s.at, tz)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-ink-3">没有符合条件的提交。</p>
            )}
            <Pagination page={page} total={list.length} pageSize={SIZE} pageSizeOptions={[]} unit="次" link={{ path: "/insights/coding", params }} className="mt-4" />
            {rows.length >= MAX_SUBMISSIONS && <p className="mt-2 text-xs text-ink-3">只统计最近 {MAX_SUBMISSIONS} 次提交。</p>}
          </section>
        </div>
      )}
    </div>
  );
}
