import type { Metadata } from "next";
import { Mic } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { aiEnabled } from "@/features/ai/client";
import { withUser } from "@/lib/db";
import { listInterviews } from "@/features/interview/service";
import { listTopics } from "@/features/taxonomy/service";
import { listPlans } from "@/features/plans/service";
import { nestedTopics, topicSubtreeIds } from "@/lib/taxonomy";
import { InterviewTabs } from "@/features/interview/components/interview-tabs";
import { InterviewStart } from "@/features/interview/components/interview-start";

export const metadata: Metadata = { title: "模拟面试" };

export default async function InterviewsPage() {
  const user = await requireUser();
  const ai = await aiEnabled(user.id);
  const { list, topics, plans } = await withUser(user.id, async (tx) => ({ list: await listInterviews(tx), topics: await listTopics(tx), plans: await listPlans(tx, "active") }));
  const subtreeCount = (id: string) => topicSubtreeIds(topics, id).reduce((n, t) => n + (topics.find((x) => x.id === t)?.questionCount ?? 0), 0);
  return (
    <div>
      <PageHeader
        title="模拟面试"
        description="像真实面试一样：一次一题、可以限时，用语音或文字作答。结束后回放自己的回答，对照参考答案自评，自评会计入复习安排。"
      />
      <InterviewTabs active="questions" />
      <InterviewStart
        ai={ai}
        topics={nestedTopics(topics).map((t) => ({ id: t.id, name: t.label, count: subtreeCount(t.id) }))}
        plans={plans.map((p) => ({ id: p.id, name: p.name }))}
      />
      <section className="mt-10">
        <h2 className="mb-3 font-semibold">记录</h2>
        {list.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-8 text-sm text-ink-3">
            <Mic className="size-4" aria-hidden="true" />
            还没有模拟面试记录。
          </p>
        ) : (
          <ul data-glide-list className="zl-tiles rounded-2xl border border-line bg-surface @5xl/page:grid-cols-2">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/interview/${s.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{s.title}</span>
                  <Badge tone={s.status === "active" ? "warning" : "outline"}>
                    {s.status === "active" ? "进行中" : `已作答 ${s.answered}/${s.total} · 已自评 ${s.rated}`}
                  </Badge>
                  <span className="text-xs text-ink-3">{s.mode === "voice" ? "语音" : "文字"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
