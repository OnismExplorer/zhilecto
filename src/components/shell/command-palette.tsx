"use client";

import { clsx } from "clsx";
import { Glide } from "@/components/ui/glide";
import { ArrowRight, BarChart3, Bell, BookOpen, BriefcaseBusiness, Camera, ClipboardCheck, Coins, CodeXml, CornerDownLeft, DatabaseBackup, FileUp, FileUser, FolderOpen, Hash, CalendarDays, Headphones, LayoutGrid, Library, MessageCircleQuestion, Mic, Network, NotebookPen, Plus, Search, Send, Settings, Sparkles, SunMedium, Target, Trophy, Users, UsersRound, WifiOff, X, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePresence } from "@/lib/motion/presence";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { Kbd, Keys, useModKey } from "@/components/ui/kbd";
import { Portal, useFocusTrap, useScrollLock } from "@/components/ui/overlay";
import { SearchField } from "@/components/ui/search-field";
import { Highlight } from "@/components/content/highlight";
import type { MatchSnippet } from "@/lib/search";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Spinner } from "@/components/ui/spinner";
import { scrollArea } from "@/components/ui/scroll-area";

type Result = { key: string; group: string; label: string; meta?: string | null; match?: MatchSnippet | null; href: string; icon: typeof Search };
type SearchData = {
  terms: string[];
  questions: { id: string; title: string; type: QuestionType; topic: string | null; match: MatchSnippet | null }[];
  knowledge: { id: string; title: string; topic: string | null; match: MatchSnippet | null }[];
  topics: { id: string; name: string }[];
  tags: { id: string; name: string }[];
};

const COMMANDS: Result[] = [
  { key: "c-practice", group: "快捷操作", label: "开始今日复习", href: "/today", icon: SunMedium },
  { key: "c-new-q", group: "快捷操作", label: "新增题目", href: "/questions/new", icon: Plus },
  { key: "c-scan", group: "快捷操作", label: "拍照录题", href: "/questions/scan", icon: Camera },
  { key: "c-new-k", group: "快捷操作", label: "新增知识点", href: "/knowledge/new", icon: Plus },
  { key: "c-exam", group: "快捷操作", label: "新建考试", href: "/exams/new", icon: ClipboardCheck },
  { key: "c-wrong", group: "快捷操作", label: "练习错题", href: "/wrong", icon: NotebookPen },
  { key: "p-questions", group: "页面", label: "题库", href: "/questions", icon: Library },
  { key: "p-knowledge", group: "页面", label: "知识库", href: "/knowledge", icon: BookOpen },
  { key: "p-exams", group: "页面", label: "考试", href: "/exams", icon: ClipboardCheck },
  { key: "p-wrong", group: "页面", label: "错题本", href: "/wrong", icon: NotebookPen },
  { key: "p-graph", group: "页面", label: "知识图谱", href: "/graph", icon: Network },
  { key: "p-plans", group: "页面", label: "学习计划", href: "/plans", icon: Target },
  { key: "p-listen", group: "页面", label: "听题", href: "/listen", icon: Headphones },
  { key: "p-insights", group: "页面", label: "学习概览", href: "/insights", icon: BarChart3 },
  { key: "p-insights-coding", group: "页面", label: "编程题统计", href: "/insights/coding", icon: CodeXml },
  { key: "p-jobs", group: "页面", label: "求职进度", href: "/jobs", icon: BriefcaseBusiness },
  { key: "p-interview", group: "页面", label: "模拟面试", href: "/interview", icon: Mic },
  { key: "p-resume", group: "页面", label: "简历深挖", href: "/interview/resume", icon: FileUser },
  { key: "p-challenge", group: "页面", label: "每周挑战", href: "/challenge", icon: Zap },
  { key: "p-banks", group: "页面", label: "共享题库", href: "/banks", icon: Users },
  { key: "p-groups", group: "页面", label: "学习小组", href: "/groups", icon: UsersRound },
  { key: "p-ask", group: "页面", label: "问资料", href: "/ask", icon: MessageCircleQuestion },
  { key: "p-ai", group: "页面", label: "AI 助手", href: "/manage/ai", icon: Sparkles },
  { key: "p-achievements", group: "页面", label: "成就", href: "/achievements", icon: Trophy },
  { key: "p-notifications", group: "页面", label: "通知", href: "/notifications", icon: Bell },
  { key: "p-offline", group: "页面", label: "离线练习", href: "/offline", icon: WifiOff },
  { key: "p-import", group: "页面", label: "导入资料", href: "/manage/import", icon: FileUp },
  { key: "p-backup", group: "页面", label: "备份与导出", href: "/manage/backup", icon: DatabaseBackup },
  { key: "p-manage", group: "页面", label: "管理", href: "/manage", icon: LayoutGrid },
  { key: "p-topics", group: "页面", label: "专题管理", href: "/manage/topics", icon: FolderOpen },
  { key: "p-tags", group: "页面", label: "标签管理", href: "/manage/tags", icon: Hash },
  { key: "p-settings", group: "页面", label: "学习设置", href: "/manage/settings", icon: Settings },
  { key: "p-synonyms", group: "页面", label: "搜索同义词", href: "/manage/settings#synonyms", icon: Search },
  { key: "p-calendar", group: "页面", label: "日历订阅", href: "/manage/settings#calendar", icon: CalendarDays },
  { key: "p-appearance", group: "页面", label: "外观与阅读", href: "/manage/settings/appearance", icon: Settings },
  { key: "p-account", group: "页面", label: "账号与安全", href: "/manage/settings/account", icon: Settings },
  { key: "p-ai-models", group: "页面", label: "AI 模型", href: "/manage/ai/models", icon: Sparkles },
  { key: "p-points", group: "页面", label: "积分与商城", href: "/points", icon: Coins },
  { key: "p-contributions", group: "页面", label: "我的投稿", href: "/contributions", icon: Send },
];

const Ctx = createContext<() => void>(() => {});
export const useCommandPalette = () => useContext(Ctx);

/** Ctrl/⌘ K or "/" anywhere: jump to pages, run common actions, search all content. */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, [contenteditable=true]");
      if (e.key === "?" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcuts((o) => !o);
        return;
      }
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <Palette open={open} onClose={() => setOpen(false)} />
      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
    </Ctx.Provider>
  );
}

function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { mounted, state } = usePresence(open, 160);
  const panel = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [data, setData] = useState<SearchData | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const modKey = useModKey();
  useScrollLock(mounted);
  useFocusTrap(panel, open);

  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (!term) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (res.ok) setData((await res.json()) as SearchData);
      } catch {
        /* aborted or offline */
      } finally {
        setLoading(false);
      }
    }, 140);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, open]);

  const results = useMemo<Result[]>(() => {
    const term = q.trim().toLowerCase();
    const cmds = COMMANDS.filter((c) => !term || c.label.toLowerCase().includes(term));
    if (!term || !data) return cmds;
    return [
      ...data.questions.map((x) => ({ key: `q-${x.id}`, group: "题目", label: x.title, meta: [TYPE_LABEL[x.type], x.topic].filter(Boolean).join(" · "), match: x.match, href: `/questions/${x.id}`, icon: Library })),
      ...data.knowledge.map((x) => ({ key: `k-${x.id}`, group: "知识点", label: x.title, meta: x.topic, match: x.match, href: `/knowledge/${x.id}`, icon: BookOpen })),
      ...data.topics.map((x) => ({ key: `t-${x.id}`, group: "专题", label: x.name, href: `/questions?topic=${x.id}`, icon: FolderOpen })),
      ...data.tags.map((x) => ({ key: `g-${x.id}`, group: "标签", label: `#${x.name}`, href: `/questions?tag=${x.id}`, icon: Hash })),
      ...cmds,
      { key: "ask", group: "搜索", label: `问资料：“${q.trim()}”`, meta: "AI 从你的笔记和题目里找答案，并标出处", href: `/ask?q=${encodeURIComponent(q.trim())}`, icon: MessageCircleQuestion },
      { key: "all", group: "搜索", label: `在题库中搜索“${q.trim()}”`, href: `/questions?q=${encodeURIComponent(q.trim())}`, icon: Search },
    ];
  }, [q, data]);
  const current = Math.min(active, Math.max(0, results.length - 1));
  // Highlights only while the results belong to the words in the box.
  const terms = q.trim() && data ? data.terms : [];

  const go = (r: Result) => {
    onClose();
    setQ("");
    router.push(r.href);
  };
  useEffect(() => {
    panel.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  if (!mounted) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-[85] flex items-start justify-center px-3 pt-[max(12vh,env(safe-area-inset-top))] sm:px-6">
        <div className="zl-backdrop absolute inset-0 bg-[rgb(12_20_16/0.32)] backdrop-blur-[3px]" data-state={state} onClick={onClose} aria-hidden="true" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label="搜索与跳转"
          data-state={state}
          className="zl-overlay zl-popover relative flex max-h-[70dvh] w-full max-w-xl flex-col overflow-hidden rounded-card"
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (Math.min(a, results.length - 1) + (e.key === "ArrowDown" ? 1 : -1) + results.length) % Math.max(1, results.length));
            } else if (e.key === "Enter" && results[current]) {
              e.preventDefault();
              go(results[current]);
            }
          }}
        >
          <div className="border-b border-line p-3">
            <SearchField
              data-autofocus
              value={q}
              onValueChange={(v) => {
                setQ(v);
                setActive(0);
                if (!v.trim()) setData(null);
              }}
              placeholder="搜索题目、知识点或页面"
              aria-label="搜索"
              inputClassName="pr-14"
              trailing={loading ? <Spinner className="mr-1.5 size-4 text-pine" /> : q ? undefined : (
                  <>
                    <Kbd className="mr-1 max-sm:hidden">Esc</Kbd>
                    {/* No Esc key on a phone: a button closes the panel. */}
                    <button type="button" onClick={onClose} aria-label="关闭" className="zl-press zl-hit flex size-8 items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 sm:hidden">
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </>
                )}
            />
          </div>
          <ul role="listbox" aria-label="结果" className={clsx("relative min-h-0 flex-1 overscroll-contain p-2", scrollArea())}>
            <Glide follow={`[data-index="${current}"]`} deps={[current, results]} className="rounded-xl bg-wash-2" />
            {results.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-3">{loading ? "正在搜索…" : "没有找到相关内容"}</li>}
            {results.map((r, i) => {
              const header = r.group !== results[i - 1]?.group ? r.group : null;
              const Icon = r.icon;
              return (
                <li key={r.key} role="presentation">
                  {header && <div className="px-3 pt-3 pb-1 text-2xs font-medium tracking-[0.14em] text-ink-3">{header}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === current}
                    data-index={i}
                    onPointerMove={() => setActive(i)}
                    onClick={() => go(r)}
                    className="relative z-10 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
                  >
                    <span className={clsx("flex size-8 shrink-0 items-center justify-center rounded-lg transition-[background-color,color,box-shadow,transform] duration-300 [transition-timing-function:var(--spring-bouncy)]", i === current ? "bg-surface text-pine shadow-[0_0_0_0.5px_rgb(var(--shade)/0.1),0_1px_3px_rgb(var(--shade)/0.1)]" : "bg-wash-2 text-ink-3")}>
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-ink">{terms.length ? <Highlight text={r.label} terms={terms} /> : r.label}</span>
                      {r.match ? (
                        <span className="block truncate text-xs text-ink-3">
                          <span className="mr-1 text-ink-2">{r.match.label}</span>
                          <Highlight text={r.match.text} terms={terms} />
                        </span>
                      ) : (
                        r.meta && <span className="block truncate text-xs text-ink-3">{r.meta}</span>
                      )}
                    </span>
                    {i === current ? <CornerDownLeft className="size-4 shrink-0 animate-pop text-pine" aria-hidden="true" /> : <ArrowRight className="size-4 shrink-0 text-ink-3/0" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="hidden items-center gap-4 border-t border-line px-5 py-2.5 text-2xs text-ink-3 sm:flex">
            <span className="flex items-center gap-1.5"><Keys keys={["↑", "↓"]} />选择</span>
            <span className="flex items-center gap-1.5"><Kbd>Enter</Kbd>打开</span>
            <span className="ml-auto flex items-center gap-1.5">随时按<Keys keys={[modKey, "K"]} />或<Kbd>/</Kbd>打开 · <Kbd>?</Kbd>查看全部快捷键</span>
          </div>
        </div>
      </div>
    </Portal>
  );
}
