import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { Bot } from "lucide-react";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { DayBars } from "@/features/admin/components/day-bars";
import { StatTile } from "@/features/admin/components/stat-tile";
import { AiAdminTabs } from "@/features/ai/components/ai-admin-tabs";
import { SiteLimitsForm, UserLimitsButton } from "@/features/ai/components/ai-limits";
import { UsageHeatmap } from "@/features/ai/components/usage-heatmap";
import { USAGE_RANGES, usageReport, type UsageTotals } from "@/features/ai/usage-report";
import { compactCount } from "@/lib/count";

export const metadata: Metadata = { title: "AI 用量与限额" };

const md = (day: string) => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;

/** Shares of the calls as thin bars of one hue, longest first, with the numbers beside them. */
function Shares({ title, rows, total }: { title: string; rows: (UsageTotals & { name: string })[]; total: number }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="mb-4 text-sm font-medium">{title}</h2>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.name} className="text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate" title={r.name}>{r.name}</span>
              <span className="tabular shrink-0 text-xs text-ink-3">
                <span className="font-medium text-ink-2">{compactCount(r.calls)}</span> 次 · {compactCount(r.input + r.output)} token
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line/70" aria-hidden="true">
              <div className="h-full rounded-full bg-pine/85" style={{ width: `${Math.max(1.5, (r.calls / Math.max(1, total)) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function AdminAiUsagePage({ searchParams }: PageProps<"/admin/ai/usage">) {
  const admin = await requireAdminPage("ai.manage");
  const { access } = await adminAccess();
  const sp = await searchParams;
  const range = USAGE_RANGES.find((r) => String(r) === sp.days) ?? 30;
  const r = await usageReport(admin.id, range);
  const canOpen = access.permissions.includes("users.view");
  // Ninety daily bars would be hairlines on a phone: weeks instead.
  const bars =
    range === 90
      ? Array.from({ length: Math.ceil(r.days.length / 7) }, (_, i) => {
          const week = r.days.slice(Math.max(0, r.days.length - (i + 1) * 7), r.days.length - i * 7);
          return { day: week[0].day, label: `${md(week[0].day)} – ${md(week.at(-1)!.day)}`, value: week.reduce((n, d) => n + d.calls, 0) };
        }).reverse()
      : r.days.map((d) => ({ day: d.day, value: d.calls }));
  return (
    <div>
      <PageHeader title="AI 用量与限额" description="谁在用、用了多少、有没有失败。只统计次数和 token，不记录任何内容；明细保留半年。" />
      <AiAdminTabs active="usage" />
      <div className="mb-4">
        <NavTabs aria-label="统计范围" tabs={USAGE_RANGES.map((d) => ({ href: `/admin/ai/usage?days=${d}`, label: `近 ${d} 天`, active: d === range }))} />
      </div>
      <div className="space-y-4">
        <section aria-label="合计" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="调用次数" value={compactCount(r.total.calls)} hint={`共享模型 ${compactCount(r.total.shared)} · 个人密钥 ${compactCount(r.total.calls - r.total.shared)}`} />
          <StatTile label="使用人数" value={compactCount(r.total.users)} hint={r.total.users ? `人均 ${(r.total.calls / r.total.users).toFixed(1)} 次` : "—"} />
          <StatTile label="Token" value={compactCount(r.total.input + r.total.output)} hint={`输入 ${compactCount(r.total.input)} · 输出 ${compactCount(r.total.output)}`} />
          <StatTile label="失败" value={compactCount(r.total.failed)} hint={r.total.calls ? `占 ${((r.total.failed / r.total.calls) * 100).toFixed(1)}%` : "—"} />
        </section>
        {r.heat.some((d) => d.calls > 0) && <UsageHeatmap title="近半年每日用量" days={r.heat} />}
        {r.total.calls === 0 ? (
          <EmptyState icon={<Bot className="size-5" />} title={`近 ${range} 天没有人使用 AI`}>
            有人使用拆题、评测、追问等功能后，这里会显示用量。
          </EmptyState>
        ) : (
          <>
            <DayBars title={range === 90 ? "每周调用" : "每日调用"} unit="次" span={`近 ${range} 天`} data={bars} endLabel={range === 90 ? "本周" : "今天"} />
            <div className="grid gap-4 lg:grid-cols-2">
              <Shares title="按功能" rows={r.features.map((f) => ({ ...f, name: f.label }))} total={r.total.calls} />
              <Shares title="按模型" rows={r.models.map((m) => ({ ...m, name: m.model }))} total={r.total.calls} />
            </div>
          </>
        )}
        {r.users.length > 0 && (
          <section className="rounded-2xl border border-line bg-surface" aria-labelledby="by-user">
            <h2 id="by-user" className="px-5 pt-5 pb-2 text-sm font-medium">
              按用户
              {r.users.length >= 50 && <span className="ml-2 font-normal text-ink-3">调用最多的 50 人</span>}
            </h2>
            <ul className="divide-y divide-line">
              {r.users.map((u) => {
                const name = u.displayName || u.email.split("@")[0];
                const own = [u.limits.hourly != null && `每小时 ${u.limits.hourly} 次`, u.limits.daily != null && `共享每天 ${u.limits.daily} 次`].filter(Boolean).join(" · ");
                return (
                  <li key={u.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-baseline gap-2">
                        {canOpen ? (
                          <Link href={`/admin/users/${u.id}`} className="shrink-0 truncate font-medium hover:text-pine">
                            {name}
                          </Link>
                        ) : (
                          <span className="shrink-0 truncate font-medium">{name}</span>
                        )}
                        <span className="min-w-0 truncate text-xs text-ink-3">{u.email}</span>
                      </div>
                      <div className="tabular mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-3">
                        <span>
                          <span className="font-medium text-ink-2">{compactCount(u.calls)}</span> 次
                        </span>
                        <span>共享 {compactCount(u.shared)}</span>
                        <span>{compactCount(u.input + u.output)} token</span>
                        {u.failed > 0 && <span>失败 {compactCount(u.failed)}</span>}
                        {own && <span className="text-pine">单独限额：{own}</span>}
                      </div>
                    </div>
                    <UserLimitsButton user={{ id: u.id, name }} site={r.limits} own={u.limits} />
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="limits">
          <h2 id="limits" className="mb-1 font-semibold">全站限额</h2>
          <p className="mb-4 text-sm text-ink-3">对所有没有单独设置的用户生效。失败的调用也算一次。</p>
          <SiteLimitsForm initial={r.limits} />
        </section>
      </div>
    </div>
  );
}
