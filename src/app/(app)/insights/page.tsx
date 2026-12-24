import type { Metadata } from "next";
import { BarChart3, CodeXml, Layers } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { RatingBadge } from "@/components/ui/badge";
import { ActivityChart } from "@/components/content/activity-chart";
import { Meter, RatingBar } from "@/components/content/rating-bar";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import type { Rating } from "@/lib/review/scheduler";
import { getProfile } from "@/features/practice/service";
import { submissionCounts } from "@/features/insights/coding-service";
import { accuracyByType, dailyActivity, examHistory, hardestQuestions, MIN_RATINGS, reviewForecast, topicStats, WINDOW_DAYS, type TopicStat } from "@/features/insights/service";
import { Disclosure } from "@/components/ui/disclosure";
import { AccuracyBars, ExamTrend, ForecastChart } from "@/features/insights/components/charts";
import { getEngagement } from "@/features/engagement/service";
import { Heatmap, StreakBadge } from "@/features/engagement/components/engagement";
import { mdToPlain } from "@/lib/plain-text";
import { localDateKey } from "@/lib/time";
import { knowledgeCounts } from "@/features/knowledge/review-service";

export const metadata: Metadata = { title: "学习概览" };

export default async function InsightsPage() {
  const user = await requireUser();
  const data = await withUser(user.id, async (tx) => {
    const profile = await getProfile(tx, user.id);
    const tz = profile.timezone;
    const [topics, days, hardest, cards, accuracy, exams, engagement, forecast, coding] = await Promise.all([
      topicStats(tx),
      dailyActivity(tx, tz),
      hardestQuestions(tx),
      knowledgeCounts(tx),
      accuracyByType(tx),
      examHistory(tx),
      getEngagement(tx, user.id, 364),
      reviewForecast(tx, tz, profile.dailyNewLimit),
      submissionCounts(tx),
    ]);
    return { topics, days, hardest, cards, accuracy, exams, engagement, forecast, coding, tz };
  });
  const totalQuestions = data.topics.reduce((a, t) => a + t.questions, 0);
  const ratings = data.days.reduce((a, d) => a + d.again + d.hard + d.good, 0);
  const weak = data.topics.filter((t) => t.struggle !== null && t.struggle >= 0.4);

  if (!totalQuestions) {
    return (
      <div>
        <PageHeader title="学习概览" />
        <EmptyState icon={<BarChart3 className="size-5" />} title="还没有可统计的内容">
          添加题目并完成几次练习后，这里会按专题显示进度和自评分布。
        </EmptyState>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="学习概览"
        description={`未来的复习安排，以及近 ${WINDOW_DAYS} 天的学习节奏、客观题正确率、考试成绩与自评分布。`}
      />
      {/* Phones: one column, the overview first. Wide screens: the year of activity, what is coming
          and the topics in a main column; the smaller cards (knowledge cards, hardest questions,
          accuracy, exams) in a rail beside it — two abreast below it until there is room. */}
      <div className="grid gap-6 @7xl/page:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @7xl/page:items-start">
        <div className="grid min-w-0 gap-6">
          <section className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
              <h2 className="font-semibold">学习节奏</h2>
              <StreakBadge streak={data.engagement.streak} includesToday={data.engagement.streakIncludesToday} best={data.engagement.best} restCards={data.engagement.restCards} />
            </div>
            <Heatmap days={data.engagement.days} goal={data.engagement.goal} />
          </section>
          <div className="grid gap-6 @5xl/page:grid-cols-2">
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6" aria-labelledby="forecast-title">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="forecast-title" className="font-semibold">
                  未来 30 天复习量
                </h2>
                <Link href="/manage/settings" className="text-xs text-pine hover:underline">
                  调整每日新题上限
                </Link>
              </div>
              <ForecastChart {...data.forecast} />
            </section>
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">近 14 天每日自评</h2>
                <span className="text-sm text-ink-3 tabular">共 {ratings} 次</span>
              </div>
              <ActivityChart days={data.days} />
            </section>
          </div>
          <section className="min-w-0 pt-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">专题</h2>
              <span className="text-xs text-ink-3">按「不会」「模糊」占比从高到低；近期自评少于 {MIN_RATINGS} 次的专题排在后面</span>
            </div>
            {weak.length > 0 && (
              <p className="mb-3 text-sm text-ink-2">
                需要多花时间的专题：
                {weak.slice(0, 3).map((t, i) => (
                  <span key={t.topicId ?? "none"}>
                    {i > 0 && "、"}
                    <Link href={`/questions?topic=${t.topicId ?? "none"}&mastery=due`} className="font-medium text-pine hover:underline">
                      {t.name}
                    </Link>
                  </span>
                ))}
                ，可以在题库中按专题筛选后「练习筛选结果」
              </p>
            )}
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <ul className="divide-y divide-line">
                {data.topics.slice(0, TOPICS_SHOWN).map((t) => (
                  <TopicRow key={t.topicId ?? "none"} t={t} />
                ))}
              </ul>
              {data.topics.length > TOPICS_SHOWN && (
                <Disclosure className="border-t border-line" summaryClassName="w-full justify-center px-4 py-3 text-sm font-medium text-pine" summary={<>展开其余 {data.topics.length - TOPICS_SHOWN} 个专题</>}>
                  <ul className="divide-y divide-line border-t border-line">
                    {data.topics.slice(TOPICS_SHOWN).map((t) => (
                      <TopicRow key={t.topicId ?? "none"} t={t} />
                    ))}
                  </ul>
                </Disclosure>
              )}
            </div>
          </section>
        </div>
        <aside className="grid min-w-0 gap-6 @5xl/page:grid-cols-2 @5xl/page:items-start @7xl/page:grid-cols-1" aria-label="更多统计">
          <section className="min-w-0 self-start rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-semibold">知识卡片</h2>
            <p className="mt-2 text-sm text-ink-3 tabular">
              到期 {data.cards.due} 张 · 未复习 {data.cards.fresh} 张
            </p>
            <Link href="/knowledge/review" className={buttonClass("secondary", "md", "mt-4 w-full")}>
              <Layers className="size-4" aria-hidden="true" />
              开始卡片复习
            </Link>
          </section>
          {data.coding.total > 0 && (
            <section className="min-w-0 self-start rounded-2xl border border-line bg-surface p-5">
              <h2 className="font-semibold">编程题</h2>
              <p className="mt-2 text-sm text-ink-3 tabular">
                练习中提交 {data.coding.total} 次 · 通过 {data.coding.accepted} 次
              </p>
              <Link href="/insights/coding" className={buttonClass("secondary", "md", "mt-4 w-full")}>
                <CodeXml className="size-4" aria-hidden="true" />
                通过率、用时与常见错误
              </Link>
            </section>
          )}
          <section className="min-w-0">
            <h2 className="mb-3 font-semibold">近期最常「不会」的题</h2>
            {data.hardest.length ? (
              <ul data-glide-list className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {data.hardest.map((q) => (
                  <li key={q.id}>
                    <Link href={`/questions/${q.id}`} className="flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1 truncate text-sm">{mdToPlain(q.prompt)}</span>
                      <span className="shrink-0 text-xs text-ink-3 tabular">不会 {q.again} 次</span>
                      <RatingBadge rating={q.lastRating as Rating | null} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-ink-3">近 {WINDOW_DAYS} 天没有「不会」的自评。</p>
            )}
          </section>
          {(data.accuracy.length > 0 || data.exams.length > 0) && (
            <>
              <section className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
                <h2 className="font-semibold">客观题正确率</h2>
                <p className="mt-0.5 mb-4 text-xs text-ink-3">近 30 天练习与考试中自动判分的作答（多选、填空按得分比例计）</p>
                {data.accuracy.length ? <AccuracyBars rows={data.accuracy} /> : <p className="text-sm text-ink-3">还没有自动判分的作答。</p>}
              </section>
              <section className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
                <h2 className="mb-4 font-semibold">考试成绩</h2>
                {data.exams.length ? (
                  <ExamTrend
                    points={data.exams.map((x) => ({ id: x.id, title: x.title, date: localDateKey(x.submittedAt, data.tz).slice(5).replace("-", "/"), score: x.score, total: x.total }))}
                  />
                ) : (
                  <p className="text-sm text-ink-3">
                    还没有交卷的考试。
                    <Link href="/exams/new" className="text-pine hover:underline">
                      新建一场
                    </Link>
                  </p>
                )}
              </section>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Topics shown before the rest of the list is folded away (weakest first). */
const TOPICS_SHOWN = 8;

function TopicRow({ t }: { t: TopicStat }) {
  return (
    <li className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_180px_240px] sm:items-center sm:px-5">
      <div className="min-w-0">
        <Link href={`/questions?topic=${t.topicId ?? "none"}`} className="font-medium hover:text-pine">
          {t.name}
        </Link>
        <div className="text-xs text-ink-3 tabular">
          {t.questions} 道 · 到期 {t.due}
          {t.struggle !== null && ` · 不会/模糊占 ${Math.round(((t.again + t.hard) / (t.again + t.hard + t.good)) * 100)}%`}
        </div>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3 tabular">复习过 {t.reviewed} / {t.questions}</div>
        <Meter value={t.reviewed} max={t.questions} label={`${t.name} 覆盖`} />
      </div>
      <RatingBar again={t.again} hard={t.hard} good={t.good} />
    </li>
  );
}
