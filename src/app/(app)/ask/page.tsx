import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { aiEnabled } from "@/features/ai/client";
import { AskLibrary } from "@/features/ai/components/ask-library";
import { listTopics } from "@/features/taxonomy/service";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "问资料" };

export default async function AskPage({ searchParams }: PageProps<"/ask">) {
  const user = await requireUser();
  const sp = await searchParams;
  const ai = await aiEnabled(user.id);
  const topics = ai ? await withUser(user.id, listTopics) : [];
  // Something to start from: the topics with the most in them.
  const starters = topics
    .map((t) => ({ name: t.name, n: Number(t.knowledgeCount) * 2 + Number(t.questionCount) }))
    .filter((t) => t.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((t) => `${t.name}里我记过哪些要点？`);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="问资料" description="用一句话提问，AI 只从你的知识点和题目里找答案，并标出每句话的出处。" />
      {ai ? (
        <AskLibrary userId={user.id} initial={typeof sp.q === "string" ? sp.q.slice(0, 500) : ""} starters={starters} />
      ) : (
        <Alert tone="info" title="AI 未启用" actions={<Link href="/manage/ai/models" className={buttonClass("primary", "sm")}>去设置模型</Link>}>
          在「模型设置」中填入自己的模型密钥，或申请使用管理员共享模型，即可提问。
        </Alert>
      )}
    </div>
  );
}
