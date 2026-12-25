import type { Metadata } from "next";
import { Disclosure } from "@/components/ui/disclosure";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/markdown";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { TYPE_LABEL, repeatsBoard } from "@/lib/question-types";
import { Badge } from "@/components/ui/badge";
import { getSessionUser } from "@/lib/auth/session";
import { getSharedBank } from "@/features/banks/service";
import { SubscribeShared } from "@/features/banks/components/join-bank-button";

export const metadata: Metadata = { title: "共享题库", robots: { index: false, follow: false } };

/** Public, read-only view of a shared bank (no account needed). */
export default async function SharedBankPage({ params }: PageProps<"/s/[token]">) {
  const { token } = await params;
  if (!/^[\w-]{16,64}$/.test(token)) notFound();
  const user = await getSessionUser();
  const bank = await getSharedBank(token, user?.id ?? null);
  if (!bank) notFound();
  return (
    <div className="min-h-dvh bg-paper">
      <header className="border-b border-line bg-surface/70">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Link href={user ? "/today" : "/login"} className="flex items-center gap-2">
            <span className="brand-mark inline-flex">
              <Image src="/brand/zhilecto-mark.png" alt="" width={30} height={23} />
            </span>
            <span className="font-semibold tracking-[0.08em]">知拾</span>
          </Link>
          <span className="text-sm text-ink-3">共享题库</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <p className="text-meta text-ink-3">由 {bank.ownerName} 分享 · {bank.questions.length} 道题</p>
        <h1 className="mt-1.5 text-display font-semibold tracking-tight">{bank.name}</h1>
        {bank.description && <p className="mt-3 text-body leading-relaxed text-ink-2">{bank.description}</p>}
        <div className="mt-6">
          <SubscribeShared token={token} signedIn={!!user} subscribed={bank.subscribed} bankId={bank.id} />
        </div>
        <ol className="mt-10 space-y-4">
          {bank.questions.map((q, i) => (
            <li key={q.id} className="rounded-2xl border border-line bg-surface p-5">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                <span className="tabular">{i + 1}</span>
                {q.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[q.type]}</Badge>}
                <Badge tone="pine">{q.topicName || "未分类"}</Badge>
                {q.tagNames.slice(0, 3).map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
              <div className="text-lead font-semibold leading-relaxed">
                <Markdown className="prose-question" bankRef={token}>
                  {q.prompt}
                </Markdown>
              </div>
              {(q.type === "single" || q.type === "multiple" || q.type === "ordering" || q.type === "output") && (
                <div className="mt-3">
                  <AnswerKeyView type={q.type} options={q.options} answerKey={q.type === "output" ? q.answerKey : null} bankRef={token} hideKey />
                </div>
              )}
              <Disclosure className="mt-3" summaryClassName="text-sm text-pine" summary={<>查看要点与答案</>}>
                <div className="mt-3 space-y-3">
                  {q.type !== "essay" && <AnswerKeyView type={q.type} options={q.options} answerKey={q.answerKey} bankRef={token} />}
                  {q.keyPointsMd.trim() && <Markdown bankRef={token}>{q.keyPointsMd}</Markdown>}
                  {!repeatsBoard(q) && <Markdown bankRef={token}>{q.answerMd}</Markdown>}
                </div>
              </Disclosure>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
