import type { Metadata } from "next";
import { Headphones } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { ListenPlayer } from "@/features/listen/components/listen-player";
import { LISTEN_MAX, listenKnowledge, listenQuestions } from "@/features/listen/service";
import { parseQuestionFilters, questionFilterQuery } from "@/features/questions/filters";

export const metadata: Metadata = { title: "听题" };

const SOURCES = [
  { query: "mastery=due", label: "到期题", short: "到期" },
  { query: "mastery=new", label: "新题", short: "新题" },
  { query: "wrong=1", label: "错题", short: "错题" },
  { query: "starred=1", label: "收藏", short: "收藏" },
  { query: "from=all", label: "全部", short: "全部" },
  { query: "from=knowledge", label: "知识卡片", short: "知识" },
] as const;

export default async function ListenPage({ searchParams }: PageProps<"/listen">) {
  const user = await requireUser();
  const sp = await searchParams;
  const filters = questionFilterQuery(parseQuestionFilters(sp)).slice(1);
  // Without anything chosen: what is due today.
  const source = sp.from === "knowledge" ? "from=knowledge" : sp.from === "all" ? "from=all" : filters || "mastery=due";
  const f = parseQuestionFilters(source === "mastery=due" ? { ...sp, mastery: "due", sort: "due" } : sp);
  const items = await withUser(user.id, (tx) => (source === "from=knowledge" ? listenKnowledge(tx) : listenQuestions(tx, f)));
  const chosen = SOURCES.some((s) => s.query === source);
  return (
    <div>
      <PageHeader title="听题" description="先读题，留时间想一想，再读答案，自动播放下一题。适合走路、做家务时听。" />
      <NavTabs aria-label="听什么" className="mb-6" tabs={SOURCES.map((s) => ({ href: `/listen?${s.query}`, label: s.label, short: s.short, active: s.query === source }))} />
      {!chosen && <p className="-mt-3 mb-5 text-sm text-ink-3">按题库的筛选条件播放{items.length === LISTEN_MAX ? `前 ${LISTEN_MAX} 道` : ` ${items.length} 道`}，编程题和代码输出题除外。</p>}
      {items.length ? (
        <ListenPlayer key={source} items={items} />
      ) : (
        <EmptyState
          icon={<Headphones className="size-5" />}
          title={source === "mastery=due" ? "现在没有到期的题" : "这里还没有可以听的内容"}
          actions={
            <Link href={source === "from=all" ? "/questions/new" : "/listen?from=all"} className={buttonClass("secondary")}>
              {source === "from=all" ? "新增题目" : "听全部题目"}
            </Link>
          }
        >
          编程题和代码输出题不适合用耳朵听，不会出现在这里。
        </EmptyState>
      )}
    </div>
  );
}
