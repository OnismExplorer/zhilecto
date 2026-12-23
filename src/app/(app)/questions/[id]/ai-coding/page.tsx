import { notFound } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile } from "@/features/practice/service";
import { getQuestion } from "@/features/questions/service";
import { listSubmissions, publicReport } from "@/features/ai-coding/service";
import { resolveCodingProfile } from "@/features/ai-coding/generation";
import { taskManifest } from "@/features/ai-coding/catalog";
import { EvaluationPanel } from "@/features/ai-coding/components/evaluation-panel";
import { getJudge } from "@/lib/judge";
import { Markdown } from "@/components/markdown";
import { CodingStatement } from "@/components/content/coding-statement";
import type { CodingKey } from "@/lib/question-types";

export const metadata = { title: "AI 编程评测" };
export default async function AiCodingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { q, reports, timezone } = await withUser(user.id, async (tx) => ({ q: await getQuestion(tx, id), reports: (await listSubmissions(tx, id)).map(publicReport), timezone: (await getProfile(tx, user.id)).timezone }));
  if (!q || q.type !== "coding" || q.archivedAt) notFound();
  let model: string | null = null, readyError: string | null = null;
  // Same resolution as the submission and the worker; only the model name reaches the browser.
  try { model = (await resolveCodingProfile(user.id))?.model ?? null; } catch { /* source-code mode needs no model */ }
  try { await withUser(user.id, (tx) => taskManifest(id, (q.answerKey as { language?: string } | null)?.language ?? "javascript", tx)); }
  catch (e) { readyError = e instanceof Error ? e.message : "此题暂时无法自动评测"; }
  // The worker judges; here it is only known whether this process has a judge too (it usually shares the settings).
  const judgeNote = getJudge().available ? null : "网站还没有配置判题服务（JUDGE_URL 或 JUDGE_LOCAL_URL）。如果评测 worker 也没有配置，评测会直接结束，不会调用模型。";
  return <div className="mx-auto max-w-3xl space-y-7">
    <Link href={`/questions/${id}`} className="inline-block text-sm text-ink-3 hover:text-ink">← 返回题目</Link>
    <header><h1 className="text-2xl font-semibold">AI 编程评测</h1><p className="mt-2 text-sm text-ink-3">用生成作品的实际表现验证你的提示词。</p></header>
    <section className="border-b border-line pb-6" aria-label="题目需求">{q.title && <h2 className="mb-3 text-xl font-semibold">{q.title}</h2>}<Markdown>{q.prompt}</Markdown><CodingStatement coding={q.answerKey as CodingKey} /></section>
    <EvaluationPanel questionId={id} coding={q.answerKey as CodingKey} initial={reports} model={model} timezone={timezone} readyError={readyError} judgeNote={judgeNote} />
  </div>;
}
