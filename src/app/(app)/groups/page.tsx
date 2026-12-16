import type { Metadata } from "next";
import Link from "next/link";
import { UsersRound } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { groupBoard, listGroups } from "@/features/groups/service";
import { MAX_GROUPS, MAX_MEMBERS } from "@/features/groups/together";
import { GroupForm } from "@/features/groups/components/group-form";

export const metadata: Metadata = { title: "学习小组" };

export default async function GroupsPage() {
  const user = await requireUser();
  const groups = await listGroups(user.id);
  const boards = await Promise.all(groups.map((g) => groupBoard(user.id, g.id)));
  return (
    <div>
      <PageHeader
        title="学习小组"
        description={`和 1–${MAX_MEMBERS - 1} 位朋友组队：每天有一半以上的人学了，就算「一起学了」，一起连续的天数往上涨；每周还有一个大家一起完成的目标。组内只看得到学没学、学了几次，看不到具体题目和对错。`}
      />
      <div className="grid items-start gap-x-8 gap-y-10 @5xl/page:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {groups.length === 0 ? (
            <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-8 text-sm text-ink-3">
              <UsersRound className="size-4" aria-hidden="true" />
              还没有加入学习小组。新建一个并邀请朋友，或打开朋友发来的邀请链接。
            </p>
          ) : (
            <ul className="grid gap-3 @3xl/page:grid-cols-2">
              {groups.map((g, i) => {
                const b = boards[i];
                return (
                  <li key={g.id}>
                    <Link href={`/groups/${g.id}`} className="block rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-pine/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{g.name}</span>
                        {g.isOwner && <Badge tone="outline">组长</Badge>}
                      </div>
                      <p className="mt-2 text-sm text-ink-3 tabular">
                        {g.memberCount} 人 · 一起连续 {b?.together.streak ?? 0} 天
                        {b && b.together.present >= 2 && ` · 今天 ${b.together.studiedToday}/${b.together.present} 人已学`}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="mb-3 font-semibold">新建小组</h2>
          {groups.length >= MAX_GROUPS ? <p className="text-sm text-ink-3">最多同时加入 {MAX_GROUPS} 个学习小组。</p> : <GroupForm />}
        </section>
      </div>
    </div>
  );
}
