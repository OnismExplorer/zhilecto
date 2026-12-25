import { SIMILAR_TYPES } from "@/features/ai/schemas";
import type { Metadata } from "next";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { ArrowLeft, BookOpen, CodeXml, ExternalLink, History, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge, RatingBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { TrashButton, TrashedNotice } from "@/features/trash/components/trash-actions";
import { RATING_LABEL } from "@/lib/review/scheduler";
import { StarButton } from "@/components/content/star-button";
import { aiEnabled } from "@/features/ai/client";
import { FollowupButton, SimilarButton } from "@/features/ai/components/followup-button";
import { describeDue, formatDateTime } from "@/lib/time";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { TYPE_LABEL, repeatsBoard } from "@/lib/question-types";
import type { CodingKey } from "@/lib/question-types";
import { CodingStatement } from "@/components/content/coding-statement";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { SpeakQuestion } from "@/components/speech/speak-question";
import { AnswerGate } from "@/features/questions/components/answer-gate";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { ArchiveButton, ResetProgressButton } from "@/features/questions/components/question-actions";
import { listOfficialBanks } from "@/features/banks/service";
import { ContributeButton } from "@/features/contributions/components/contribute-button";
import { getQuestion, getReviewHistory } from "@/features/questions/service";
import { countRevisions } from "@/features/revisions/service";
import { submissionCounts } from "@/features/insights/coding-service";
import { getProfile } from "@/features/practice/service";
import { questionNotes } from "@/features/questions/notes";
import { QuestionNote } from "@/components/content/question-note";
import { FindPassage } from "@/components/content/find-passage";
import { PickText } from "@/features/questions/components/pick-text";
import { mdToPlain } from "@/lib/plain-text";
import { NAV_BACK } from "@/lib/motion/nav";
import { solutionsView, type SolutionSort } from "@/features/solutions/service";
import { SolutionsPanel } from "@/features/solutions/components/solutions-panel";

export const metadata: Metadata = { title: "题目详情" };

export default async function QuestionDetailPage({ params, searchParams }: PageProps<"/questions/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const q = await getQuestion(tx, id);
    if (!q) return null;
    const [history, profile, notes, official, [origin], revisions, submissions] = await Promise.all([
      getReviewHistory(tx, id),
      getProfile(tx, user.id),
      questionNotes(tx, [id]),
      listOfficialBanks(tx),
      tx<{ fromBank: boolean }[]>`SELECT origin_bank_question_id IS NOT NULL AS from_bank FROM questions WHERE ${tx.owner()} AND id = ${id}`,
      countRevisions(tx, "question", id),
      q.type === "coding" ? submissionCounts(tx, id) : null,
    ]);
    // Questions copied from a bank are not offered back to the official banks.
    const banks = origin?.fromBank ? [] : official.map((b) => ({ id: b.id, name: b.name, category: b.category }));
    return { q, history, tz: profile.timezone, now: tx.now, note: notes.get(id)?.bodyMd ?? "", banks, revisions, submissions };
  });
  if (!data) notFound();
  const { q, history, tz, now, banks, revisions, submissions } = data;
  const sort: SolutionSort = sp.sort === "clever" || sp.sort === "new" ? sp.sort : "clear";
  const solutions = await solutionsView(user.id, id, sort);
  const ai = await aiEnabled(user.id);
  const hasProgress = !!q.review?.dueAt;
  const spoken = { type: q.type, title: q.title, prompt: q.prompt, options: q.options, answerKey: q.answerKey, keyPointsMd: q.keyPointsMd, answerMd: q.answerMd };

  return (
    <div>
      <Link href="/questions" transitionTypes={NAV_BACK} className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        题库
      </Link>

      {sp.created === "1" && (
        <Alert tone="success" className="mb-6" title="题目已保存" actions={<Link href="/questions/new" className={buttonClass("secondary", "sm")}>再新增一道</Link>}>
          它会作为新题出现在今日练习中。
        </Alert>
      )}
      {sp.saved === "1" && <Alert tone="success" className="mb-6">修改已保存并同步。</Alert>}
      {sp.answerChanged === "1" && hasProgress && (
        <Alert tone="info" className="mb-6" title="答案已更新" actions={<ResetProgressButton questionId={q.id} variant="soft" />}>
          复习进度没有自动变化。如果答案改动较大，希望从头开始复习，可以重置这道题的进度。
        </Alert>
      )}
      {q.deletedAt && <TrashedNotice kind="question" id={q.id} deletedAt={q.deletedAt} now={now} />}
      {q.archivedAt && !q.deletedAt && (
        <Alert tone="warning" className="mb-6" title="这道题已归档">
          已归档的题目不会进入新的练习，复习历史仍保留。
        </Alert>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone="outline">{TYPE_LABEL[q.type]}</Badge>
            <TaxonomyLabel kind="topic" name={q.topicName ?? "未分类"} color={q.topicColor} href={q.topicId ? `/manage/topics/${q.topicId}` : undefined} />
            <Badge tone="outline">{DIFFICULTY_LABEL[q.difficulty]}</Badge>
            {q.tags.map((t) => (
              <TaxonomyLabel key={t.id} kind="tag" name={t.name} color={t.color} href={`/manage/tags/${t.id}`} />
            ))}
            <SpeakQuestion q={spoken} part="question" className="-my-1.5 ml-auto" />
          </div>
          {q.title && <h1 className="mb-4 text-2xl font-semibold">{q.title}</h1>}
          <div className={q.title ? "text-base leading-relaxed" : "text-xl font-semibold leading-relaxed tracking-tight sm:text-heading"}>
            <Markdown className="prose-question">{q.prompt}</Markdown>
          </div>
          {q.type === "coding" && <CodingStatement coding={q.answerKey as CodingKey} />}
          {!q.deletedAt && <div className="mt-5 flex flex-wrap gap-2">
            {!q.archivedAt && <PracticeTheseButton questionIds={[q.id]} label="练这道题" variant="primary" />}
            <Link href={`/questions/${q.id}/edit`} className={buttonClass("secondary", "md")}>
              <Pencil className="size-4" aria-hidden="true" />
              编辑
            </Link>
            <StarButton kind="question" id={q.id} starred={!!q.starredAt} />
            {q.type === "coding" && !q.archivedAt && <Link href={`/questions/${q.id}/ai-coding`} className={buttonClass("secondary", "md")}>AI 编程评测</Link>}
            {ai && (
              <>
                <FollowupButton questionId={q.id} />
                {SIMILAR_TYPES.includes(q.type) && <SimilarButton questionId={q.id} />}
              </>
            )}
            <ArchiveButton questionId={q.id} archived={!!q.archivedAt} />
            <TrashButton kind="question" id={q.id} back="/questions" />
          </div>}

          {(q.type === "single" || q.type === "multiple" || q.type === "ordering" || q.type === "output") && (
            <div className="mt-8">
              <AnswerKeyView type={q.type} options={q.options} answerKey={q.type === "output" ? q.answerKey : null} hideKey />
            </div>
          )}
          <FindPassage />
          <div className="mt-10 space-y-8">
            <AnswerGate open={sp.reveal === "1"}>
              <PickText className="space-y-8" source={{ title: q.title || mdToPlain(q.prompt, 60), topic: q.topicName ?? "", tags: q.tags.map((t) => t.name), knowledgeIds: q.knowledge.map((k) => k.id) }} ai={ai}>
                <SpeakQuestion q={spoken} part="answer" className="-mb-4 -ml-3" />
                {q.type !== "essay" && <AnswerKeyView type={q.type} options={q.options} answerKey={q.answerKey} />}
                {q.keyPointsMd.trim() && (
                  <Section title="核心要点" tone="pine">
                    <Markdown>{q.keyPointsMd}</Markdown>
                  </Section>
                )}
                {!repeatsBoard(q) && (
                  <Section title={q.type === "essay" ? "完整答案" : q.type === "coding" ? "参考实现与解析" : "解析"}>
                    <Markdown>{q.answerMd}</Markdown>
                  </Section>
                )}
                {q.pitfallsMd.trim() && (
                  <Section title="易错提醒" tone="hard">
                    <Markdown>{q.pitfallsMd}</Markdown>
                  </Section>
                )}
                {q.personalAnswerMd.trim() && (
                  <Section title="我的回答">
                    <Markdown>{q.personalAnswerMd}</Markdown>
                  </Section>
                )}
                <QuestionNote questionId={q.id} initial={data.note} />
              </PickText>
            </AnswerGate>
            <section>
              <h2 className="mb-3 text-meta font-semibold tracking-wide text-ink-3">关联知识</h2>
              {q.knowledge.length ? (
                <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                  {q.knowledge.map((k) => (
                    <li key={k.id}>
                      <Link href={`/knowledge/${k.id}`} className="flex min-h-14 items-start gap-3 px-4 py-3 hover:bg-surface-2">
                        <BookOpen className="mt-0.5 size-4 shrink-0 text-pine" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block font-medium">
                            {k.title}
                            {k.archived && <span className="ml-2 text-xs font-normal text-ink-3">（已归档）</span>}
                          </span>
                          {k.summary && <span className="mt-0.5 block truncate text-sm text-ink-3">{k.summary}</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-3">
                  暂无关联。
                  {!q.deletedAt && (
                    <>
                      <Link href={`/questions/${q.id}/edit`} className="text-pine hover:underline">
                        编辑题目
                      </Link>
                      以关联知识点。
                    </>
                  )}
                </p>
              )}
            </section>
            {(q.sourceUrl || q.sourceNote) && (
              <section className="text-sm text-ink-3">
                来源：
                {q.sourceUrl && (
                  <a href={q.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-pine hover:underline">
                    {new URL(q.sourceUrl).hostname}
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                )}
                {q.sourceUrl && q.sourceNote && " · "}
                {q.sourceNote}
              </section>
            )}
            {solutions && (
              <SolutionsPanel
                questionId={q.id}
                sort={sort}
                data={{ ...solutions, posts: solutions.posts.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })), mine: solutions.mine && { ...solutions.mine, createdAt: solutions.mine.createdAt.toISOString() } }}
              />
            )}
          </div>
        </article>

        <aside className="space-y-6 lg:sticky lg:top-12 lg:self-start">
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <h2 className="text-sm font-semibold">复习状态</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <Row label="最近自评">
                <RatingBadge rating={hasProgress ? (q.review?.lastRating ?? null) : null} />
              </Row>
              <Row label="下次复习">{hasProgress ? describeDue(q.review!.dueAt, now, tz) : "新题，尚未安排"}</Row>
              <Row label="复习次数">{q.review?.reviewCount ?? 0} 次</Row>
              <Row label="连续熟悉">{q.review?.familiarStreak ?? 0} 次</Row>
            </dl>
            {hasProgress && (
              <div className="mt-5 border-t border-line pt-4">
                <ResetProgressButton questionId={q.id} />
                <p className="mt-2 text-xs text-ink-3">重置后回到新题，历史记录保留。</p>
              </div>
            )}
          </section>
          {submissions && submissions.total > 0 && (
            <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">提交记录</h2>
                <Link href={`/questions/${q.id}/submissions`} className="inline-flex items-center gap-1 text-sm text-pine hover:underline">
                  <CodeXml className="size-3.5" aria-hidden="true" />
                  查看代码
                </Link>
              </div>
              <p className="tabular mt-1.5 text-xs leading-relaxed text-ink-3">
                提交 {submissions.total} 次，通过 {submissions.accepted} 次。
              </p>
            </section>
          )}
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">历史版本</h2>
              {revisions > 0 && (
                <Link href={`/questions/${q.id}/history`} className="inline-flex items-center gap-1 text-sm text-pine hover:underline">
                  <History className="size-3.5" aria-hidden="true" />
                  {revisions} 个较早版本
                </Link>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
              {revisions > 0 ? `第 ${q.version} 版，更新于 ${formatDateTime(q.updatedAt, tz)}。可以对比之前的写法，或恢复到某个版本。` : "修改并保存后，修改前的内容会保留在这里，可以对比或恢复。"}
            </p>
          </section>
          {banks.length > 0 && !q.archivedAt && (
            <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <h2 className="text-sm font-semibold">分享给更多人</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-3">觉得这道题整理得好？投稿到官方题库，收录后获得积分。</p>
              <div className="mt-3 -ml-2">
                <ContributeButton questionId={q.id} banks={banks} />
              </div>
            </section>
          )}
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <h2 className="text-sm font-semibold">复习记录</h2>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-ink-3">还没有自评记录。</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {history.map((h) => (
                  <li key={h.id} className="flex items-start justify-between gap-3 text-sm">
                    {h.kind === "rating" ? (
                      <>
                        <span className="flex items-center gap-2">
                          <RatingBadge rating={h.rating} />
                          {h.wasNew && <span className="text-xs text-ink-3">首次</span>}
                        </span>
                        <span className="tabular text-right text-xs text-ink-3">{formatDateTime(h.at, tz)}</span>
                      </>
                    ) : (
                      <>
                        <span className="text-ink-2">重置进度</span>
                        <span className="tabular text-xs text-ink-3">{formatDateTime(h.at, tz)}</span>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-ink-3">
              规则：{RATING_LABEL.again} 10 分钟后、{RATING_LABEL.hard} 1 天后、{RATING_LABEL.good} 依次 1 / 3 / 7 / 14 / 30 天后再复习。
            </p>
          </section>
          <p className="px-1 text-xs text-ink-3">
            创建于 {formatDateTime(q.createdAt, tz)} · 更新于 {formatDateTime(q.updatedAt, tz)}
          </p>
        </aside>
      </div>
    </div>
  );
}

function Section({ title, tone, children }: { title: string; tone?: "pine" | "hard"; children: React.ReactNode }) {
  return (
    <section>
      <h2 className={`mb-3 text-meta font-semibold tracking-wide ${tone === "pine" ? "text-pine" : tone === "hard" ? "text-hard" : "text-ink-3"}`}>{title}</h2>
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}
