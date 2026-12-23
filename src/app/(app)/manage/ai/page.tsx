import type { Metadata } from "next";
import Link from "next/link";
import { Disclosure } from "@/components/ui/disclosure";
import { Sparkles } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { withAdmin, withUser } from "@/lib/db";
import { aiConfig } from "@/features/ai/client";
import { modelSettingsView } from "@/features/ai/model-settings";
import { listDrafts } from "@/features/ai/service";
import { aiUsed, limitsOf, usageByDay } from "@/features/ai/usage";
import { UsageHeatmap } from "@/features/ai/components/usage-heatmap";
import { AiTools } from "@/features/ai/components/ai-tools";
import { DraftInbox } from "@/features/ai/components/draft-inbox";
import { getProfile } from "@/features/practice/service";
import { listTopics } from "@/features/taxonomy/service";
import { Settings2 } from "lucide-react";

export const metadata: Metadata = { title: "AI 助手" };

export default async function AiPage() {
  const user = await requireUser();
  const cfg = await aiConfig(user.id);
  // Why it is off, when it is: an application waiting, or approved before the shared model is on.
  const view = cfg ? null : await modelSettingsView(user.id);
  const request = view?.requests.find((r) => r.status !== "rejected");
  const waitingForShared = request?.status === "approved" && !view?.sharedAvailable;
  const limits = await withAdmin((tx) => limitsOf(tx, user.id));
  const { drafts, done, unclassified, topics, used, days } = await withUser(user.id, async (tx) => {
    const [drafts, done, [{ n }], topics] = await Promise.all([
      listDrafts(tx, "pending"),
      listDrafts(tx, "done"),
      tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND archived_at IS NULL AND topic_id IS NULL`,
      listTopics(tx),
    ]);
    return { drafts, done, unclassified: n, topics, used: await aiUsed(tx), days: await usageByDay(tx, (await getProfile(tx, user.id)).timezone) };
  });
  return (
    <div>
      <BackLink href="/manage">管理</BackLink>
      <PageHeader
        title="AI 助手"
        description="把面经拆成题目、为题目分类、生成面试追问。AI 的结果都先进入下方的待确认草稿，你修改并确认后才会写入题库。"
        actions={
          <Link href="/manage/ai/models" className={buttonClass("secondary")}>
            <Settings2 className="size-4" aria-hidden="true" />
            模型设置
          </Link>
        }
      />
      {!cfg ? (
        <Alert tone="info" title="AI 助手未启用" actions={<Link href="/manage/ai/models" className={buttonClass("primary", "sm")}>去设置模型</Link>}>
          {waitingForShared
            ? "你的共享模型申请已通过，但管理员还没有启用共享模型；启用后这里会自动可用，无需重新申请。也可以先在「模型设置」中填入自己的模型密钥。"
            : request?.status === "pending"
              ? "你的共享模型申请正在等待管理员审批。也可以先在「模型设置」中填入自己的模型密钥。"
              : "在「模型设置」中填入自己的模型密钥，或申请使用管理员共享模型，即可使用拆题、分类、追问与答案评测。"}
        </Alert>
      ) : (
        <>
          <p className="mb-6 text-sm text-ink-3">
            当前模型 <span className="font-medium text-ink-2">{cfg.model}</span> · 只有在你点击按钮时，所选材料才会发送给模型服务；不会自动上传题库。
            <span className="mt-1 block">
              最近一小时已用 <span className="tabular font-medium text-ink-2">{used.hour} / {limits.hourly}</span> 次
              {cfg.shared && limits.daily != null && (
                <>
                  ，24 小时内使用共享模型 <span className="tabular font-medium text-ink-2">{used.day} / {limits.daily}</span> 次
                </>
              )}
              。
            </span>
          </p>
          <AiTools unclassified={unclassified} topics={topics.map((t) => t.name)} />
        </>
      )}
      <section className="mt-12">
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <Sparkles className="size-4 text-pine" aria-hidden="true" />
          待确认草稿 {drafts.length > 0 && <span className="text-sm font-normal text-ink-3">（{drafts.length}）</span>}
        </h2>
        <DraftInbox drafts={drafts.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }))} />
        {done.length > 0 && (
          <Disclosure className="mt-6 text-sm" summaryClassName="text-ink-3" summary={<>已处理的草稿（{done.length}）</>}>
            <ul className="mt-2 space-y-1 text-ink-3">
              {done.map((d) => (
                <li key={d.id}>
                  {d.status === "accepted" ? "已确认" : "已丢弃"} · {d.title} · {d.createdAt.toLocaleString("zh-CN")}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
      </section>
      {days.some((d) => d.calls > 0) && (
        <div className="mt-12">
          <UsageHeatmap title="我的 AI 用量 · 近半年" days={days} />
        </div>
      )}
    </div>
  );
}
