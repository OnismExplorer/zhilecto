/**
 * 成就: milestones of learning, each unlocked once and kept (with its date) even if the number
 * behind it later drops. Shared by the server (unlocking) and the pages (badges, progress).
 */
export type AchievementMetric = "reviews" | "best" | "activeDays" | "questions" | "knowledge" | "exams" | "perfectExams" | "interviews" | "contributions" | "shares";

export type AchievementIcon = "sprout" | "swords" | "mountain" | "flame" | "calendar" | "sun" | "library" | "network" | "clipboard" | "trophy" | "mic" | "send" | "share";

export type Achievement = { code: string; title: string; desc: string; metric: AchievementMetric; goal: number; icon: AchievementIcon; tier: "bronze" | "silver" | "gold" };

export const ACHIEVEMENTS: Achievement[] = [
  { code: "first_review", title: "初次复习", desc: "评分第一道题", metric: "reviews", goal: 1, icon: "sprout", tier: "bronze" },
  { code: "reviews_100", title: "百题斩", desc: "累计复习 100 次", metric: "reviews", goal: 100, icon: "swords", tier: "silver" },
  { code: "reviews_1000", title: "千锤百炼", desc: "累计复习 1000 次", metric: "reviews", goal: 1000, icon: "mountain", tier: "gold" },
  { code: "streak_7", title: "一周不断", desc: "连续学习 7 天", metric: "best", goal: 7, icon: "flame", tier: "bronze" },
  { code: "streak_30", title: "月度坚持", desc: "连续学习 30 天", metric: "best", goal: 30, icon: "flame", tier: "silver" },
  { code: "streak_100", title: "百日之功", desc: "连续学习 100 天", metric: "best", goal: 100, icon: "sun", tier: "gold" },
  { code: "days_50", title: "积少成多", desc: "累计学习 50 天", metric: "activeDays", goal: 50, icon: "calendar", tier: "silver" },
  { code: "questions_50", title: "题库初成", desc: "题库收录 50 道题", metric: "questions", goal: 50, icon: "library", tier: "bronze" },
  { code: "knowledge_20", title: "知识成网", desc: "整理 20 条知识点", metric: "knowledge", goal: 20, icon: "network", tier: "bronze" },
  { code: "first_exam", title: "初试锋芒", desc: "交卷完成第一场考试", metric: "exams", goal: 1, icon: "clipboard", tier: "bronze" },
  { code: "perfect_exam", title: "满分答卷", desc: "一场考试全部答对", metric: "perfectExams", goal: 1, icon: "trophy", tier: "gold" },
  { code: "interview_5", title: "对答如流", desc: "完成 5 次模拟面试", metric: "interviews", goal: 5, icon: "mic", tier: "silver" },
  { code: "contributor", title: "题库贡献者", desc: "投稿被官方题库收录", metric: "contributions", goal: 1, icon: "send", tier: "silver" },
  { code: "sharer", title: "乐于分享", desc: "分享一张学习卡片", metric: "shares", goal: 1, icon: "share", tier: "bronze" },
];

/** Points for each achievement unlocked (once). */
export const ACHIEVEMENT_POINTS = 10;

export const achievementByCode = (code: string) => ACHIEVEMENTS.find((a) => a.code === code) ?? null;
