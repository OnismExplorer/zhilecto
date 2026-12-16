import type { Metadata } from "next";
import { RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { listBanks, listOfficialBanks } from "@/features/banks/service";
import { OfficialCatalog } from "@/features/banks/components/official-catalog";
import { CreateBankForm } from "@/features/banks/components/create-bank-form";

export const metadata: Metadata = { title: "共享题库" };

const ROLE = { owner: "我创建的", editor: "协作编辑", viewer: "订阅 / 只读" } as const;

export default async function BanksPage() {
  const user = await requireUser();
  const { banks, official } = await withUser(user.id, async (tx) => {
    const [all, official] = await Promise.all([listBanks(tx), listOfficialBanks(tx)]);
    // Official banks joined as a reader appear in the 题库广场 above, not among "my" banks.
    return { banks: all.filter((b) => !b.official || b.role !== "viewer"), official };
  });
  return (
    <div>
      <PageHeader
        title="共享题库"
        description="把整理好的题目放进共享题库：用链接公开只读分享、邀请他人一起编辑，或订阅别人的题库。订阅会把题目复制到你的私人题库，学习记录始终只属于你。"
      />
      {official.length > 0 && (
        <section className="mb-12" aria-labelledby="catalog-title">
          <div className="mb-4">
            <h2 id="catalog-title" className="zl-section-title font-semibold">题库广场</h2>
            <p className="mt-1 text-sm text-ink-3">官方整理的题库。加入后题目进入你的题库，参与每日复习、练习与考试；官方更新时自动同步。</p>
          </div>
          <OfficialCatalog banks={official} />
        </section>
      )}
      {official.length > 0 && <h2 className="zl-section-title mb-4 font-semibold">我的共享题库</h2>}
      {/* Wide screens: the banks on the left, the form for a new one kept in view beside them. */}
      <div className="grid items-start gap-x-8 gap-y-10 @5xl/page:grid-cols-[minmax(0,1fr)_24rem] @7xl/page:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="min-w-0">
          {banks.length === 0 ? (
            <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-8 text-sm text-ink-3">
              <Users className="size-4" aria-hidden="true" />
              还没有共享题库。可以新建一个，或打开别人分享给你的链接。
            </p>
          ) : (
            <ul className="grid gap-3 @3xl/page:grid-cols-2">
              {banks.map((b) => (
                <li key={b.id}>
                  <Link href={`/banks/${b.id}`} className="zl-breathe flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 truncate font-semibold">{b.name}</span>
                      <Badge tone={b.role === "owner" ? "pine" : "outline"}>{ROLE[b.role]}</Badge>
                    </div>
                    {b.description && <p className="mt-1 line-clamp-2 text-sm text-ink-3">{b.description}</p>}
                    <div className="mt-auto flex flex-wrap items-center gap-3 pt-4 text-xs text-ink-3 tabular">
                      <span>{b.questionCount} 道题</span>
                      <span>{b.memberCount} 位成员</span>
                      {b.subscribed && (
                        <span className={b.updatesAvailable ? "inline-flex items-center gap-1 font-medium text-hard" : ""}>
                          {b.updatesAvailable ? (
                            <>
                              <RefreshCw className="size-3" aria-hidden="true" />
                              {b.updatesAvailable} 项可同步
                            </>
                          ) : (
                            "已订阅，已是最新"
                          )}
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <section className="@container rounded-2xl border border-line bg-surface p-5 sm:p-6 @5xl/page:sticky @5xl/page:top-8">
          <h2 className="mb-4 font-semibold">新建共享题库</h2>
          <CreateBankForm />
        </section>
      </div>
    </div>
  );
}
