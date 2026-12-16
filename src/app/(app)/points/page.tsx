import type { Metadata } from "next";
import Link from "next/link";
import { Coins, Send } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/button";
import { WatercolorBloom } from "@/components/ui/nature";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { pointsView } from "@/features/points/service";
import { EARN_RULES } from "@/features/points/catalog";
import { Shop } from "@/features/points/components/shop";
import { PointHistoryButton } from "@/features/points/components/point-history";
import { TourTrigger } from "@/features/onboarding/components/tour";
import { SHOP_TOUR } from "@/features/onboarding/tours";

export const metadata: Metadata = { title: "积分与商城" };

export default async function PointsPage() {
  const user = await requireUser();
  const v = await withUser(user.id, (tx) => pointsView(tx, user.id));
  return (
    <div>
      <PageHeader
        title="积分与商城"
        description="学习、分享和投稿都能攒积分，用来兑换休息卡、分享卡片主题和头像框。"
        actions={
          <>
            <span className="inline-flex" data-tour="points-ledger">
              <PointHistoryButton />
            </span>
            <Link href="/contributions" className={buttonClass("secondary")}>
              <Send className="size-4" aria-hidden="true" />
              我的投稿
            </Link>
          </>
        }
      />
      <TourTrigger tour={SHOP_TOUR} />
      <div className="grid gap-x-8 gap-y-10 @5xl/page:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-10">
          <section className="relative overflow-hidden rounded-card border border-line bg-surface p-6 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-md)]" aria-label="积分余额" data-tour="points-balance">
            <WatercolorBloom tone="dusk" className="-top-24 -right-20 size-72" />
            <div className="relative flex items-end gap-3">
              <Coins className="mb-2 size-7 text-sun" aria-hidden="true" />
              <span className="font-display tabular text-jumbo leading-none font-medium text-ink">{v.balance}</span>
              <span className="mb-2 text-sm text-ink-3">积分</span>
            </div>
          </section>
          <section>
            <h2 className="zl-section-title mb-4 font-semibold">积分商城</h2>
            <Shop balance={v.balance} unlocked={v.unlocked} worn={v.worn} restCards={v.restCards} />
          </section>
        </div>
        <aside className="min-w-0" data-tour="points-rules">
          <h2 className="zl-section-title mb-4 font-semibold">怎么获得积分</h2>
          <ul className="space-y-3">
            {EARN_RULES.map((r) => (
              <li key={r.title} className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{r.title}</span>
                  <span className="tabular text-sm font-semibold text-good">{r.points}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-3">{r.desc}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
