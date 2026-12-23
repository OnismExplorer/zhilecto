import type { Metadata } from "next";
import { CopyCheck } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { DuplicateGroupCard } from "@/features/duplicates/components/duplicate-groups";
import { duplicateGroup, findDuplicates, MERGE_MAX, type DuplicateGroup } from "@/features/duplicates/service";
import { formatAgo } from "@/lib/ago";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "重复题检查" };

const idsParam = z.string().transform((s) => s.split(",")).pipe(z.array(z.uuid()).min(2).max(MERGE_MAX));

export default async function DuplicatesPage({ searchParams }: PageProps<"/manage/duplicates">) {
  const user = await requireUser();
  const sp = await searchParams;
  const level = sp.level === "loose" ? "loose" : "strict";
  const picked = idsParam.safeParse(sp.ids);
  const ago = (g: DuplicateGroup, now: Date) => Object.fromEntries(g.items.flatMap((q) => (q.lastReviewedAt ? [[q.id, `上次在${formatAgo(q.lastReviewedAt, now)}`]] : [])));

  if (picked.success) {
    const { group, now } = await withUser(user.id, async (tx) => ({ group: await duplicateGroup(tx, picked.data), now: tx.now }));
    return (
      <div>
        <BackLink href="/questions">题库</BackLink>
        <PageHeader title="合并题目" description="选一道保留，其余的学习记录和内容并入它。" />
        {group ? (
          <DuplicateGroupCard group={group} index={0} ago={ago(group, now)} picked />
        ) : (
          <EmptyState icon={<CopyCheck className="size-5" />} title="没有可以合并的题目" actions={<Link href="/questions" className={buttonClass("secondary")}>回到题库</Link>}>
            这些题目可能已经合并或删除。
          </EmptyState>
        )}
      </div>
    );
  }

  const { found, now } = await withUser(user.id, async (tx) => ({ found: await findDuplicates(tx, level), now: tx.now }));
  return (
    <div>
      <BackLink href="/manage">管理</BackLink>
      <PageHeader title="重复题检查" description="找出题库里问法相近的题目，对照后合并成一道，复习记录不会丢。" />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <NavTabs
          aria-label="相似程度"
          tabs={[
            { href: "/manage/duplicates", label: "几乎相同", active: level === "strict" },
            { href: "/manage/duplicates?level=loose", label: "比较相似", active: level === "loose" },
          ]}
        />
        <p className="text-sm text-ink-3">
          检查了 {found.checked} 道使用中的题目{found.total > 0 && `，有 ${found.total} 组`}
          {found.total > found.groups.length && `，先列出最像的 ${found.groups.length} 组`}
        </p>
      </div>
      {found.groups.length ? (
        <div className="space-y-4">
          {found.groups.map((g, i) => (
            <DuplicateGroupCard key={g.items.map((q) => q.id).join()} group={g} index={i} ago={ago(g, now)} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<CopyCheck className="size-5" />}
          title={level === "strict" ? "没有几乎相同的题目" : "没有比较相似的题目"}
          actions={
            level === "strict" ? (
              <Link href="/manage/duplicates?level=loose" className={buttonClass("secondary")}>
                看看比较相似的
              </Link>
            ) : undefined
          }
        >
          也可以在题库里勾选几道题，用批量栏的「合并」自己指定。
        </EmptyState>
      )}
    </div>
  );
}
