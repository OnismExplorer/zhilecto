import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { withAdmin } from "@/lib/db";
import { requireAdminPage } from "@/features/admin/guard";
import { communitySettings, listTerms, moderationLog, moderationQueue, REPORT_HIDE } from "@/features/solutions/service";
import { CommunitySettings, ModerationQueue, TermsEditor } from "@/features/solutions/components/community-console";
import { CATEGORIES, isCategory } from "@/lib/moderation/lexicon";

export const metadata: Metadata = { title: "社区审核" };

const EVENT: Record<string, string> = {
  blocked: "拦截提交",
  pending: "待审核",
  published: "直接公开",
  reported: "被举报",
  hidden: "举报后隐藏",
  approved: "审核公开",
  kept: "维持公开（清除举报）",
  rejected: "下架",
  deleted: "作者删除",
};

export default async function AdminCommunityPage() {
  const admin = await requireAdminPage("community.moderate");
  const { settings, queue, terms, log } = await withAdmin(async (tx) => ({
    settings: await communitySettings(tx),
    queue: await moderationQueue(tx, admin.id),
    terms: await listTerms(tx, admin.id),
    log: await moderationLog(tx, admin.id),
  }));
  return (
    <div className="max-w-3xl space-y-12">
      <PageHeader
        title="社区审核"
        description="题解区的开关、待审核和被举报的题解、审核词库，以及处理记录。每篇题解发布前都会自动检查：违法违规的内容不能提交，联系方式和站外链接不能出现，辱骂会被打码；每个人的第一篇和命中「先审后发」词的题解，要在这里审核后才公开。"
      />
      <section className="space-y-4">
        <h2 className="zl-section-title font-semibold">开关</h2>
        <CommunitySettings enabled={settings.enabled} linkAllow={settings.linkAllow.join("\n")} />
      </section>
      <section className="space-y-4">
        <h2 className="zl-section-title font-semibold">待处理（{queue.length}）</h2>
        <p className="text-sm text-ink-3">包括待审核的题解、被举报后仍公开的题解（举报满 {REPORT_HIDE} 次才会自动隐藏），以及已自动隐藏、等你复核的题解。</p>
        <ModerationQueue items={queue.map((q) => ({ ...q, reports: q.reports.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() })), updatedAt: undefined }))} />
      </section>
      <section className="space-y-4">
        <h2 className="zl-section-title font-semibold">词库</h2>
        <p className="text-sm text-ink-3">
          内置词库只收录界定明确、不会误伤技术讨论的违法违规词。涉政、宗教、民族等类别没有公开的权威词表、口径也会变化，请在这里导入你选用的词表（例如商用内容安全服务提供的词库），并定期更新。
        </p>
        <TermsEditor terms={terms.map((t) => ({ term: t.term, category: t.category, action: t.action }))} />
      </section>
      <section className="space-y-4">
        <h2 className="zl-section-title font-semibold">处理记录</h2>
        <p className="text-sm text-ink-3">最近 100 条。记录长期保存，不会自动清理。</p>
        {log.length ? (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface text-sm">
            {log.map((l) => (
              <li key={l.id} className="space-y-1 px-4 py-3">
                <p className="flex flex-wrap gap-x-3 text-xs text-ink-3 tabular">
                  <span>{new Date(l.createdAt).toISOString().replace("T", " ").slice(0, 19)}</span>
                  <span className="font-medium text-ink-2">{EVENT[l.event] ?? l.event}</span>
                  <span>{l.userEmail ?? "（账号已删除）"}</span>
                  {l.categories && <span>{l.categories.split(",").map((c) => (isCategory(c) ? CATEGORIES[c] : c)).join("、")}</span>}
                </p>
                {l.terms && <p className="text-xs text-ink-3">命中：{l.terms}</p>}
                {l.excerpt && <p className="line-clamp-2 text-xs text-ink-2">{l.excerpt}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">还没有记录。</p>
        )}
      </section>
    </div>
  );
}
