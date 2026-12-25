import type { Metadata } from "next";
import { BriefcaseBusiness, BarChart3, Bell, Camera, ChevronRight, ClipboardCheck, Coins, Database, FileUp, Headphones, Images, MessageCircleQuestion, Mic, Network, NotebookPen, Send, ServerCog, Settings, Sparkles, Tags, Target, Trophy, Users, UsersRound, WifiOff, Zap } from "lucide-react";
import Link from "next/link";
import { LogoutButton } from "@/components/shell/logout-button";
import { InstallCard } from "@/components/shell/install-card";
import { requireUser } from "@/lib/auth/session";
import { withAdmin, withUser } from "@/lib/db";
import { consoleAccess } from "@/features/admin/actor";
import { getEngagement } from "@/features/engagement/service";
import { GoalRing, Heatmap, StreakBadge } from "@/features/engagement/components/engagement";
import { wrongBookCount } from "@/features/wrongbook/service";
import { WatercolorBloom } from "@/components/ui/nature";
import { pointBalance } from "@/features/points/service";
import { UserAvatar } from "@/components/shell/user-avatar";
import { unreadCount } from "@/features/notifications/service";
import { syncAchievements } from "@/features/achievements/service";
import { ACHIEVEMENTS, achievementByCode } from "@/features/achievements/catalog";
import { AchievementMedal } from "@/features/achievements/components/achievement-badge";

export const metadata: Metadata = { title: "我的" };

export default async function MePage() {
  const user = await requireUser();
  const { e, wrong, exams, points, frame, unread, achievements, answered } = await withUser(user.id, async (tx) => {
    const [e, wrong, [{ n: exams }], [p], unread, [{ n: answered }]] = await Promise.all([
      getEngagement(tx, user.id, 364),
      wrongBookCount(tx),
      tx<{ n: number }[]>`SELECT count(*) AS n FROM exams WHERE ${tx.owner()} AND status = 'active'`,
      tx<{ avatarFrame: string }[]>`SELECT avatar_frame FROM profiles WHERE ${tx.owner()}`,
      unreadCount(tx),
      tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()}`,
    ]);
    // Achievements first: unlocking one awards points, which the balance below then includes.
    const achievements = await syncAchievements(tx, user.id, e);
    return { e, wrong, exams, points: await pointBalance(tx, user.id), frame: p?.avatarFrame ?? "", unread, achievements, answered: Number(answered) };
  });
  const unlocked = achievements.states
    .filter((s) => s.unlockedAt)
    .sort((a, b) => b.unlockedAt!.getTime() - a.unlockedAt!.getTime())
    .map((s) => achievementByCode(s.code)!)
    .filter(Boolean);
  const admin = (await withAdmin((tx) => consoleAccess(tx, user.id))) !== null;
  const sections: { title: string; items: { href: string; label: string; desc: string; icon: typeof Target; badge?: string }[] }[] = [
    {
      title: "学习",
      items: [
        { href: "/notifications", label: "通知", desc: unread ? `${unread} 条未读` : "审核结果、申请与成就", icon: Bell, badge: unread ? String(unread) : undefined },
        { href: "/achievements", label: "成就", desc: `已解锁 ${unlocked.length} / ${ACHIEVEMENTS.length}`, icon: Trophy },
        { href: "/wrong", label: "错题本", desc: wrong ? `${wrong} 道待巩固` : "答错的题会收录在这里", icon: NotebookPen, badge: wrong ? String(wrong) : undefined },
        { href: "/exams", label: "考试", desc: exams ? `${exams} 场进行中` : "限时自测，交卷后出成绩", icon: ClipboardCheck },
        { href: "/graph", label: "知识图谱", desc: "专题、知识点与题目的关系", icon: Network },
        { href: "/plans", label: "学习计划", desc: "按目标岗位与日期组织", icon: Target },
        { href: "/insights", label: "学习概览", desc: "正确率、薄弱专题与趋势", icon: BarChart3 },
        { href: "/recap", label: "学习回顾", desc: "按月、按年回看学习的点滴", icon: Sparkles },
        { href: "/interview", label: "模拟面试", desc: "限时作答、录音回放", icon: Mic },
        { href: "/listen", label: "听题", desc: "读题、停顿、读答案，自动播放", icon: Headphones },
        { href: "/offline", label: "离线练习", desc: "下载题包，没网也能练", icon: WifiOff },
      ],
    },
    {
      title: "协作与智能",
      items: [
        { href: "/banks", label: "共享题库", desc: "分享、协作与订阅", icon: Users },
        { href: "/jobs", label: "求职进度", desc: "投递、面试安排与复盘", icon: BriefcaseBusiness },
        { href: "/groups", label: "学习小组", desc: "和朋友一起连续学习", icon: UsersRound },
        { href: "/challenge", label: "每周挑战", desc: "同一套题，看看超过了多少人", icon: Zap },
        { href: "/questions/scan", label: "拍照录题", desc: "拍下试卷或截图，识别成题目", icon: Camera },
        { href: "/ask", label: "问资料", desc: "从自己的笔记和题目里找答案", icon: MessageCircleQuestion },
        { href: "/manage/ai", label: "AI 助手", desc: "拆题、分类、追问与评测", icon: Sparkles },
        { href: "/points", label: "积分与商城", desc: `${points} 积分 · 兑换休息卡、卡片主题`, icon: Coins },
        { href: "/contributions", label: "我的投稿", desc: "投稿到官方题库，收录得积分", icon: Send },
      ],
    },
    {
      title: "资料",
      items: [
        { href: "/manage/import", label: "导入", desc: "表格、Anki、Markdown、编程题题目包", icon: FileUp },
        { href: "/manage/backup", label: "备份与导出", desc: "完整备份、恢复与导出", icon: Database },
        { href: "/manage/attachments", label: "附件", desc: "图片与录音", icon: Images },
        { href: "/manage/topics", label: "专题与标签", desc: "整理分类", icon: Tags },
        { href: "/manage/settings", label: "设置", desc: "学习、外观与阅读、账号与安全", icon: Settings },
      ],
    },
    ...(admin ? [{ title: "站点后台", items: [{ href: "/admin", label: "站点后台", desc: "管理整个站点：用户、邀请、公告、审核与设置", icon: ServerCog }] }] : []),
  ];

  return (
    <div className="space-y-8">
      <header className="flex items-center gap-4">
        <Link href="/manage/settings/account" aria-label="更换头像与资料" className="rounded-full">
          <UserAvatar name={user.displayName} email={user.email} url={user.avatarUrl} frame={frame} className="size-14 text-xl" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{user.displayName || "我的题库"}</h1>
          <p className="truncate text-sm text-ink-3">{user.email}</p>
        </div>
      </header>

      <section aria-label="我的数据" className="animate-reveal grid grid-cols-4 divide-x divide-line rounded-2xl border border-line bg-surface py-3 shadow-[inset_0_1px_0_var(--edge-light)]">
        {(
          [
            ["学习天数", e.activeDays, "/insights"],
            ["累计作答", answered, "/insights"],
            ["最长连续", e.best, "/recap"],
            ["积分", points, "/points"],
          ] as const
        ).map(([label, value, href]) => (
          <Link key={label} href={href} className="flex flex-col items-center gap-0.5 px-1 text-center">
            <span className="tabular font-display text-xl font-semibold">{value}</span>
            <span className="text-2xs text-ink-3">{label}</span>
          </Link>
        ))}
      </section>

      {unlocked.length > 0 && (
        <Link href="/achievements" className="animate-reveal group flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-line-strong" style={{ ["--i" as string]: 1 }}>
          <span className="flex -space-x-2">
            {unlocked.slice(0, 4).map((a) => (
              <AchievementMedal key={a.code} a={a} unlocked size="sm" />
            ))}
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-medium">成就</span>
            <span className="ml-2 text-ink-3">
              已解锁 {unlocked.length} / {ACHIEVEMENTS.length}
              {achievements.unlocked.length > 0 && ` · 新解锁「${achievementByCode(achievements.unlocked[0])?.title}」`}
            </span>
          </span>
          <ChevronRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      )}

      <InstallCard />

      <section className="animate-reveal relative overflow-hidden rounded-card border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-md)] sm:p-6" aria-label="学习节奏">
        <WatercolorBloom className="-top-24 -right-20 size-72 @7xl/page:top-auto @7xl/page:-bottom-32 @7xl/page:right-auto @7xl/page:-left-24" />
        {/* Very wide screens: today's goal and the year of activity side by side. */}
        <div className="relative grid items-center gap-6 @7xl/page:grid-cols-[auto_minmax(0,1fr)] @7xl/page:gap-12">
          <div className="flex flex-wrap items-center gap-6">
            <GoalRing today={e.today} goal={e.goal} />
            <div className="space-y-3">
              <div>
                <div className="text-sm font-medium">{e.today >= e.goal ? "今日目标已完成" : `今日还差 ${e.goal - e.today} 次`}</div>
                <div className="text-xs text-ink-3">
                  每日目标 {e.goal} 次 ·{" "}
                  <Link href="/manage/settings" className="text-pine hover:underline">
                    调整
                  </Link>
                </div>
              </div>
              <StreakBadge streak={e.streak} includesToday={e.streakIncludesToday} best={e.best} restCards={e.restCards} />
            </div>
          </div>
          <div className="min-w-0">
            <Heatmap days={e.days} goal={e.goal} />
          </div>
        </div>
      </section>

      {/* Wide screens: the sections pack into two columns, their entries one per row. */}
      <div className="zl-masonry">
        {sections.map((s, si) => (
          <section key={s.title} className="animate-reveal mb-8!" style={{ ["--i" as string]: si + 1 }}>
            <h2 className="mb-3 text-meta font-medium tracking-wide text-ink-3">{s.title}</h2>
            <ul className="grid gap-2 sm:grid-cols-2 @5xl/page:grid-cols-1">
              {s.items.map(({ href, label, desc, icon: Icon, badge }) => (
                <li key={href}>
                  <Link href={href} data-spotlight className="zl-press zl-breathe group flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong">
                    <span className="zl-pebble flex size-10 shrink-0 items-center justify-center rounded-xl">
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 font-medium">
                        {label}
                        {badge && <span className="tabular shrink-0 whitespace-nowrap rounded-full bg-again px-1.5 text-2xs leading-5 text-white">{badge}</span>}
                      </span>
                      <span className="block truncate text-xs text-ink-3">{desc}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-ink-3 transition-[translate,color] duration-500 [transition-timing-function:var(--spring-gentle)] group-hover:translate-x-0.5 group-hover:text-pine" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="lg:hidden">
        <LogoutButton className="w-full justify-center rounded-2xl border border-line bg-surface" />
      </div>
    </div>
  );
}
