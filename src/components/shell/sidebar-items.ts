import { BarChart3, BookOpen, BriefcaseBusiness, ClipboardCheck, Coins, LayoutGrid, Library, MessageCircleQuestion, Mic, Network, NotebookPen, Settings, Sparkles, SunMedium, Target, Users, UsersRound, Zap } from "lucide-react";

export type SidebarItem = { href: string; label: string; icon: typeof SunMedium; /** Cannot be hidden. */ fixed?: boolean };
export type SidebarGroup = { id: string; label?: string; items: SidebarItem[] };

/** Sidebar sections (desktop), in their usual order. */
export const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    id: "main",
    items: [
      { href: "/today", label: "今日", icon: SunMedium, fixed: true },
      { href: "/questions", label: "题库", icon: Library },
      { href: "/knowledge", label: "知识库", icon: BookOpen },
      { href: "/exams", label: "考试", icon: ClipboardCheck },
      { href: "/wrong", label: "错题本", icon: NotebookPen },
      { href: "/graph", label: "知识图谱", icon: Network },
    ],
  },
  {
    id: "more",
    label: "进阶",
    items: [
      { href: "/ask", label: "问资料", icon: MessageCircleQuestion },
      { href: "/plans", label: "学习计划", icon: Target },
      { href: "/jobs", label: "求职进度", icon: BriefcaseBusiness },
      { href: "/insights", label: "学习概览", icon: BarChart3 },
      { href: "/interview", label: "模拟面试", icon: Mic },
      { href: "/challenge", label: "每周挑战", icon: Zap },
      { href: "/banks", label: "共享题库", icon: Users },
      { href: "/groups", label: "学习小组", icon: UsersRound },
      { href: "/manage/ai", label: "AI 助手", icon: Sparkles },
      { href: "/points", label: "积分与商城", icon: Coins },
    ],
  },
  {
    id: "data",
    label: "资料",
    items: [
      { href: "/manage", label: "管理", icon: LayoutGrid },
      { href: "/manage/settings", label: "设置", icon: Settings, fixed: true },
    ],
  },
];
