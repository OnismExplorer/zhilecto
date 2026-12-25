import type { Metadata } from "next";
import { BriefcaseBusiness, ArrowRight, ClipboardCheck, FileUp, Layers, Mic, NotebookPen, Play, Plus, Sparkles, Star, Timer, WifiOff, Zap } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { describeDue, formatDate, greeting, zonedTime } from "@/lib/time";
import { SkyGlyph, WatercolorBloom } from "@/components/ui/nature";
import { getTodayOverview, listPracticePresets, questionTypeCounts } from "@/features/practice/service";
import { planStatus } from "@/features/practice/plan-status";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { ContinueCard, StartPanel } from "@/features/practice/components/start-panel";
import { Alert } from "@/components/ui/alert";
import { Meter } from "@/components/content/rating-bar";
import { knowledgeCounts } from "@/features/knowledge/review-service";
import { listPlans, planProgress } from "@/features/plans/service";
import { PracticeFilteredButton } from "@/features/questions/components/practice-filtered-button";
import { wrongBookCount } from "@/features/wrongbook/service";
import { checkinMonth, getEngagement } from "@/features/engagement/service";
import { CheckinCalendar } from "@/features/engagement/components/checkin-calendar";
import { CheckinStrip } from "@/features/engagement/components/checkin-strip";
import { GoalCelebration, GoalRing, StreakBadge } from "@/features/engagement/components/engagement";
import { clsx } from "clsx";
import { autoSyncOfficial, listOfficialBanks } from "@/features/banks/service";
import { FirstRunSetup } from "@/features/banks/components/official-catalog";
import { weeklyReview } from "@/features/share/service";
import { settleDailyPoints } from "@/features/points/service";
import { WeeklyReview } from "@/features/share/components/weekly-review";
import { RecapBanner } from "@/features/share/components/recap-banner";
import { recapOffer } from "@/features/share/recap";
import { activeAnnouncements } from "@/features/announcements/service";
import { AnnouncementBanners } from "@/features/announcements/components/announcement-banner";
import { localDateKey } from "@/lib/time";
import { TourTrigger } from "@/features/onboarding/components/tour";
import { currentSprint } from "@/features/plans/sprint";
import { SprintCard } from "@/features/plans/components/sprint-card";
import { RetroCards } from "@/features/plans/components/retro-card";
import { pendingRetros } from "@/features/plans/retro";
import { RoundRetroCards } from "@/features/jobs/components/round-retro";
import { roundsToReview, upcomingRounds } from "@/features/jobs/service";
import { roundWhen } from "@/features/jobs/stages";
import { comeback } from "@/features/engagement/absence";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { CALENDAR_TOUR, TODAY_TOUR } from "@/features/onboarding/tours";
import { groupBoard, listGroups } from "@/features/groups/service";
import { TogetherCard } from "@/features/groups/components/group-board";
import { challengeWaiting } from "@/features/challenges/service";

export const metadata: Metadata = { title: "今日" };

export default async function TodayPage({ searchParams }: PageProps<"/today">) {
  const user = await requireUser();
  const { welcome } = await searchParams;
  const { o, cards, starred, plans, wrong, e, calendar, openExams, topics, tags, presets, typeCounts, official, weekly, recap, announcements, sprint, away, challenge, retros, rounds, roundReviews } = await withUser(user.id, async (tx) => {
    // Official banks the user joined bring their changes in before today's work is counted.
    await autoSyncOfficial(tx, user.id);
    const o = await getTodayOverview(tx, user.id);
    const [cards, [{ n: starred }], active, wrong, e, openExams, topics, tags, presets, typeCounts] = await Promise.all([
      knowledgeCounts(tx),
      tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND starred_at IS NOT NULL AND archived_at IS NULL`,
      listPlans(tx, "active"),
      wrongBookCount(tx),
      getEngagement(tx, user.id, 14),
      tx<{ id: string; title: string }[]>`SELECT id, title FROM exams WHERE ${tx.owner()} AND status = 'active' AND (deadline_at IS NULL OR deadline_at > ${tx.now}) ORDER BY started_at DESC LIMIT 2`,
      listTopics(tx),
      listTags(tx),
      listPracticePresets(tx, user.id),
      questionTypeCounts(tx),
    ]);
    const plans = await Promise.all(active.slice(0, 2).map((p) => planProgress(tx, p, o.timezone)));
    // Points for today's goal and streak milestones (each awarded once).
    await settleDailyPoints(tx, user.id, e);
    // First run: an empty library is offered the official banks.
    const official = o.activeTotal === 0 ? await listOfficialBanks(tx) : [];
    const weekly = o.activeTotal > 0 ? await weeklyReview(tx, user.id) : null;
    const recap = o.activeTotal > 0 ? await recapOffer(tx, localDateKey(tx.now, o.timezone)) : null;
    const announcements = await activeAnnouncements(tx);
    // This month of the 拾光日历 (after getEngagement, which records the days a 休息卡 covered).
    const calendar = o.activeTotal > 0 ? await checkinMonth(tx, e.days.at(-1)!.day.slice(0, 7)) : null;
    // 面试冲刺: the plan closest to its interview day; 好久不见 after days away (today not studied yet).
    const sprint = o.activeTotal > 0 ? await currentSprint(tx, o.timezone) : null;
    const away = o.activeTotal > 0 && e.today === 0 ? await comeback(tx, o.timezone) : null;
    const challenge = await challengeWaiting(tx, user.id);
    const retros = await pendingRetros(tx, o.timezone);
    // 求职进度: this week's interviews, and those that are over and wait for their 复盘.
    const rounds = await upcomingRounds(tx, 7);
    const roundReviews = await roundsToReview(tx, o.timezone);
    return { o, cards, starred, plans, wrong, e, calendar, openExams, topics, tags, presets, typeCounts, official, weekly, recap, announcements, sprint, away, challenge, retros, rounds, roundReviews };
  });
  // 学习小组 (the first two): read outside the transaction above, each member in their own.
  const groups = (await Promise.all((await listGroups(user.id)).slice(0, 2).map((g) => groupBoard(user.id, g.id)))).filter((g) => g !== null);
  // Other ways into today's study (pages that are only navigation live in the sidebar instead).
  const tiles = [
    { href: "/knowledge/quick", icon: Timer, title: "3 分钟速览", desc: "快速过几条知识点" },
    ...(challenge ? [{ href: "/challenge", icon: Zap, title: "本周挑战", desc: "5 道题 · 15 分钟" }] : []),
    ...(starred ? [{ href: "/questions?starred=1", icon: Star, title: "练收藏的题", desc: `${starred} 道题` }] : []),
    { href: "/interview", icon: Mic, title: "模拟面试", desc: "限时作答、录音回放" },
    { href: "/offline", icon: WifiOff, title: "离线练习", desc: "下载题包，没网也能练" },
  ];

  const attention = [
    ...rounds.slice(0, 2).map((r) => ({ href: `/jobs/${r.jobId}`, icon: BriefcaseBusiness, title: `${roundWhen(r.startsAt!, o.now, o.timezone)} ${r.name}`, desc: r.company, tone: "pine" as const })),
    ...openExams.map((x) => ({ href: `/exams/${x.id}`, icon: ClipboardCheck, title: "继续考试", desc: x.title, tone: "pine" as const })),
    ...(wrong ? [{ href: "/wrong", icon: NotebookPen, title: "错题待巩固", desc: `${wrong} 道`, tone: "again" as const }] : []),
    ...(cards.due ? [{ href: "/knowledge/review", icon: Layers, title: "知识卡片到期", desc: `${cards.due} 张`, tone: "hard" as const }] : []),
  ];

  return (
    <div>
      <AnnouncementBanners items={announcements.map((a) => ({ id: a.id, title: a.title, body: a.body, tone: a.tone, dismissible: a.dismissible }))} />
      {/* The greeting on the left; how today is going (the streak, the goal) on the right. */}
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="animate-reveal min-w-0">
          <p className="flex items-center gap-1.5 text-meta font-medium tracking-wide text-ink-3">
            <SkyGlyph hour={zonedTime(o.now, o.timezone).hour} />
            {formatDate(o.now, o.timezone)}
          </p>
          <h1 className="mt-1.5 text-display font-semibold tracking-tight sm:text-hero">
            {greeting(o.now, o.timezone)}
            {user.displayName ? `，${user.displayName}` : ""}
          </h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-x-8 gap-y-4 sm:w-auto">
          <div className="animate-reveal" style={{ ["--i" as string]: 1 }}>
            <StreakBadge streak={e.streak} includesToday={e.streakIncludesToday} best={e.best} restCards={e.restCards} />
          </div>
          {o.activeTotal > 0 && (
            <Link href="/me" data-tour="goal" className="zl-breathe animate-reveal relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-line bg-surface px-4 py-3 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong sm:w-auto sm:pr-6" data-spotlight style={{ ["--i" as string]: 2 }}>
              <WatercolorBloom tone={e.today >= e.goal ? "dusk" : "morning"} className="-right-20 -bottom-24 size-48" />
              <GoalRing today={e.today} goal={e.goal} size={68} />
              <div className="relative text-sm">
                <div className="font-medium">{e.today >= e.goal ? "今日学习目标已完成" : "今日学习目标"}</div>
                <div className="text-xs text-ink-3">{e.today >= e.goal ? "保持节奏，明天见" : `还差 ${e.goal - e.today} 次 · 自评、复习卡片都算`}</div>
              </div>
            </Link>
          )}
        </div>
      </header>
      <GoalCelebration done={o.activeTotal > 0 && e.today >= e.goal} day={e.days.at(-1)!.day} />
      {/* First-run guides: today's page once there is something to study (not after the first
          practice's guide), the calendar when reached on a later visit. */}
      {o.activeTotal > 0 && (
        <>
          <TourTrigger tour={TODAY_TOUR} />
          <TourTrigger tour={CALENDAR_TOUR} inView="calendar" />
        </>
      )}

      {/*
        Wide screens fit one screen: today's work and the other ways in on the left, the 拾光日历
        and last week in a rail beside them. Medium: the work across, then the calendar beside
        last week and the ways in. Phones: one column.
      */}
      <div
        className={clsx(
          "grid gap-x-8 gap-y-8 [grid-template-areas:'start'_'cal'_'week'_'second'_'rest']",
          "@2xl/page:grid-cols-2 @2xl/page:grid-rows-[auto_auto_auto_1fr_auto] @2xl/page:[grid-template-areas:'start_start'_'cal_week'_'cal_second'_'cal_.'_'rest_rest']",
          "@4xl/page:grid-cols-[minmax(0,1fr)_19rem] @4xl/page:grid-rows-[auto_auto_1fr] @4xl/page:[grid-template-areas:'start_cal'_'second_week'_'rest_week']",
          "@6xl/page:grid-cols-[minmax(0,1fr)_21rem]",
          "@7xl/page:grid-cols-[minmax(0,1fr)_23rem] @7xl/page:gap-x-10",
        )}
      >
        <div className="min-w-0 [grid-area:start]">
          {/* Yesterday was covered by a 休息卡 and today is still open: say so, once a day. */}
          {e.days.at(-2)?.rest && !e.streakIncludesToday && (
            <Alert tone="info" className="mb-6" title={`昨天用了 1 张休息卡，${e.streak} 天连续保住了`}>
              今天学一点，连续就能继续往上数。{e.restCards ? `还剩 ${e.restCards} 张休息卡。` : "休息卡用完了，下周一会再发 1 张。"}
            </Alert>
          )}
          {welcome === "github" && (
            <Alert tone="success" className="mb-6" title="欢迎来到知拾">
              已通过 GitHub 创建你的私人账号。可以在「管理 → 设置」中设置登录密码。
            </Alert>
          )}
          {away && !o.openSession && (
            <Alert tone="info" className="mb-6" title={`好久不见！已经 ${away.daysAway} 天没来了`}>
              <p>{away.fading ? `有 ${away.fading} 道复习过的题正在淡忘，先花两分钟拾回最要紧的几道。` : "今天学一点，把节奏接上。"}</p>
              {away.ids.length > 0 && <PracticeTheseButton questionIds={away.ids} variant="primary" size="sm" className="mt-3" label={`先做 ${away.ids.length} 道`} />}
            </Alert>
          )}
          {o.openSession && <ContinueCard session={o.openSession} />}
          <RoundRetroCards rounds={roundReviews} />
          <RetroCards plans={retros} />
          {sprint && (
            <div className="mb-6">
              <SprintCard sprint={sprint} />
            </div>
          )}
          {attention.length > 0 && (
            <ul className="mb-6 flex flex-wrap gap-2" aria-label="需要处理">
              {attention.map(({ href, icon: Icon, title, desc, tone }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className={clsx(
                      "zl-press flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm shadow-soft",
                      tone === "pine" && "border-pine/25 bg-pine-soft/70 text-pine",
                      tone === "again" && "border-again/20 bg-again-soft/70 text-again",
                      tone === "hard" && "border-hard/20 bg-hard-soft/70 text-hard",
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span className="font-medium">{title}</span>
                    <span className="max-w-40 truncate opacity-80">{desc}</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {o.activeTotal === 0 && official.length > 0 ? (
            <FirstRunSetup
              banks={official}
              extra={
                <Link href="/try" className={buttonClass("ghost", "sm")}>
                  <Play className="size-4" aria-hidden="true" />
                  试练 1 道示例题
                </Link>
              }
            />
          ) : o.activeTotal === 0 ? (
            <EmptyState
              icon={<Sparkles className="size-5" />}
              title="题库还是空的"
              actions={
                <>
                  <Link href="/try" className={buttonClass("primary")}>
                    <Play className="size-4" aria-hidden="true" />
                    试练 1 道示例题
                  </Link>
                  <Link href="/questions/new" className={buttonClass("secondary")}>
                    <Plus className="size-4" aria-hidden="true" />
                    新增题目
                  </Link>
                  <Link href="/manage/import" className={buttonClass("secondary")}>
                    <FileUp className="size-4" aria-hidden="true" />
                    批量导入
                  </Link>
                </>
              }
            >
              先用 1 道示例题走一遍练习（不会存进题库）；准备好后，录入自己的面试题或用模板批量导入。之后这里会显示每天需要复习的内容。
            </EmptyState>
          ) : (
            <section className="relative overflow-hidden rounded-card border border-line bg-surface shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-md)]">
              {/* Behind the start panel, in the lower corner (the figures above stay on clean white). */}
              <WatercolorBloom className="-right-24 -bottom-28 size-80" />
              <div className="relative grid grid-cols-3 gap-px bg-line" data-tour="today-stats">
                <Stat
                  label="到期待复习"
                  value={o.dueCount}
                  unit="道"
                  emphasis
                  hint={o.laterToday > 0 ? `今天稍后还有 ${o.laterToday} 道` : undefined}
                />
                <Stat
                  label="今日可学新题"
                  value={o.newAvailableToday}
                  unit="道"
                  hint={`每日新题上限 ${o.dailyNewLimit} · 已学新题 ${o.newLearnedToday}`}
                />
                <Stat label="今日已自评" value={o.reviewedToday} unit="次" hint={`题库共 ${o.activeTotal} 道`} />
              </div>
              <div className="relative scroll-mt-20 p-5 sm:p-7" id="start" data-tour="start">
                <StartPanel
                  hasOpenSession={!!o.openSession}
                  dueCount={o.dueCount}
                  newAvailable={o.newAvailableToday}
                  status={planStatus({ available: o.dueCount + o.newAvailableToday, nextDueAt: o.nextDueAt, laterToday: o.laterToday, now: o.now, timezone: o.timezone })}
                  topics={topics.map((t) => ({ id: t.id, name: t.name, parentId: t.parentId, questionCount: t.questionCount }))}
                  tags={tags.map((t) => ({ id: t.id, name: t.name, color: t.color, questionCount: t.questionCount }))}
                  presets={presets}
                  typeCounts={typeCounts}
                  reviewDone={`${
                    o.nextDueAt
                      ? `下一道题将在 ${describeDue(o.nextDueAt, o.now, o.timezone)} 到期。`
                      : o.newTotal > 0
                        ? "今日新题已达上限，可在设置中调整每日新题数量。"
                        : "没有到期的题目，也没有新题。"
                  }可以用「自由练习」继续做题，或浏览知识库。`}
                />
              </div>
            </section>
          )}


        </div>

        {calendar && (
          <section aria-labelledby="checkin-title" className="min-w-0 [grid-area:cal]" data-tour="calendar">
            <h2 id="checkin-title" className="mb-3 text-sm font-medium text-ink-3">
              拾光日历
            </h2>
            {/* Single column: a strip of the last days that opens the calendar; beside other content: the calendar. */}
            <div className="@2xl/page:hidden">
              <CheckinStrip recent={e.days} month={calendar} today={e.days.at(-1)!.day} todayCount={e.today} goal={e.goal} streak={e.streak} />
            </div>
            <div className="hidden @2xl/page:block">
              <CheckinCalendar initial={calendar} today={e.days.at(-1)!.day} todayCount={e.today} goal={e.goal} />
            </div>
          </section>
        )}

        {(recap || weekly) && (
          <div className="min-w-0 space-y-6 [grid-area:week]">
            {recap && <RecapBanner month={recap.month} year={recap.year} />}
            {weekly && <WeeklyReview data={weekly} />}
          </div>
        )}

        {o.activeTotal > 0 && (
          <section className="min-w-0 [grid-area:second]">
            <h2 className="mb-3 text-sm font-medium text-ink-3">换个方式学</h2>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 @2xl/page:grid-cols-2 @4xl/page:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
              {tiles.map(({ href, icon: Icon, title, desc }) => (
                <li key={href}>
                  <Link href={href} data-spotlight className="zl-press zl-breathe group flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-[inset_0_1px_0_var(--edge-light)] hover:border-line-strong">
                    <span className="zl-pebble flex size-9 shrink-0 items-center justify-center rounded-tile">
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium group-hover:text-pine">{title}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-ink-3">{desc}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="min-w-0 space-y-10 [grid-area:rest] empty:hidden">
          {plans.some((p) => p.id !== sprint?.planId) && (
            <section>
              <h2 className="mb-3 text-sm font-medium text-ink-3">学习计划</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {plans.filter((p) => p.id !== sprint?.planId).map((p) => (
                  <div key={p.id} className="rounded-2xl border border-line bg-surface p-5">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/plans/${p.id}`} className="min-w-0 truncate font-semibold hover:text-pine">
                        {p.name}
                      </Link>
                      {p.daysLeft !== null && p.daysLeft >= 0 && <span className="shrink-0 text-xs text-ink-3">还有 {p.daysLeft} 天</span>}
                    </div>
                    <div className="mt-3 mb-1 text-sm text-ink-3 tabular">
                      今日 {p.ratedToday} / {p.dailyGoal} 道{p.due > 0 && ` · ${p.due} 道到期`}
                    </div>
                    <Meter value={p.ratedToday} max={p.dailyGoal} label={`${p.name} 今日进度`} />
                    {p.questions > 0 && (
                      <div className="mt-4">
                        <PracticeFilteredButton params={{ plan: p.id }} filtered />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
          {groups.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-medium text-ink-3">学习小组</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {groups.map((g) => (
                  <div key={g.id} className="rounded-2xl border border-line bg-surface p-5">
                    <Link href={`/groups/${g.id}`} className="mb-3 block truncate font-semibold hover:text-pine">
                      {g.name}
                    </Link>
                    <TogetherCard board={g} compact />
                  </div>
                ))}
              </div>
            </section>
          )}
          {(o.recentTopics.length > 0 || o.recentKnowledge.length > 0) && (
            <div className="grid gap-8 @3xl/page:grid-cols-2">
              {o.recentTopics.length > 0 && (
                <section className="min-w-0">
                  <h2 className="mb-3 text-sm font-medium text-ink-3">最近练习的专题</h2>
                  <ul data-glide-list className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                    {o.recentTopics.map((t) => (
                      <li key={t.id}>
                        <Link
                          href={`/questions?topic=${t.id}`}
                          className="flex min-h-14 items-center justify-between gap-3 px-4 py-3"
                        >
                          <span className="truncate font-medium">{t.name}</span>
                          <span className="flex shrink-0 items-center gap-2 text-sm text-ink-3">
                            {t.dueCount > 0 ? `${t.dueCount} 道到期` : "暂无到期"}
                            <ArrowRight className="size-4" aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {o.recentKnowledge.length > 0 && (
                <section className="min-w-0">
                  <h2 className="mb-3 text-sm font-medium text-ink-3">最近查看的知识点</h2>
                  <ul data-glide-list className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                    {o.recentKnowledge.map((k) => (
                      <li key={k.id}>
                        <Link href={`/knowledge/${k.id}`} className="block min-h-14 px-4 py-3">
                          <div className="truncate font-medium">{k.title}</div>
                          {k.summary && <div className="mt-0.5 truncate text-sm text-ink-3">{k.summary}</div>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, unit, hint, emphasis }: { label: string; value: number; unit: string; hint?: string; emphasis?: boolean }) {
  return (
    <div className={`min-w-0 px-3.5 py-4 sm:px-7 sm:py-5 bg-surface`}>
      <div className="flex items-center gap-1.5 truncate text-xs text-ink-3 sm:text-meta">
        {emphasis && <span className="size-1.5 shrink-0 rounded-full bg-pine shadow-[0_0_0_3px_color-mix(in_oklab,var(--pine)_14%,transparent)]" aria-hidden="true" />}
        {label}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className={`font-display tabular text-3xl font-medium leading-none sm:text-4xl ${emphasis ? "text-pine" : "text-ink"}`}>{value}</span>
        <span className="text-xs text-ink-3 sm:text-sm">{unit}</span>
      </div>
      {hint && <div className="mt-2 text-2xs leading-snug text-ink-3 sm:text-xs">{hint}</div>}
    </div>
  );
}
