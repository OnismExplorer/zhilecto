"use client";

import { CaseResults } from "@/components/code/case-results";
import { VERDICT_LABEL, type CodingStyle } from "@/lib/coding-task";
import type { CodingKey } from "@/lib/question-types";
import type { JudgeDetail } from "@/features/questions/coding-judge";
import { clsx } from "clsx";
import { Segmented } from "@/components/ui/choice";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { Disclosure } from "@/components/ui/disclosure";
import { BookOpen, ChevronDown, ListChecks, RotateCcw, Zap } from "lucide-react";
import Link from "next/link";
import { ShareResultButton } from "@/features/share/components/share-result-button";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { AnswerInput, answerShape } from "@/components/content/answer-input";
import { RatingButtons } from "@/components/content/rating-buttons";
import { ResultReport, type ReviewItem } from "@/components/content/result-report";
import { FillBar } from "@/components/content/mastery-board";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { computeAccuracy, itemScore } from "@/lib/metrics";
import { masteryGroups } from "@/lib/mastery";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { DesignAnswer } from "@/components/content/design-answer";
import { isAnswered, isObjective, QUESTION_TYPES, TYPE_LABEL, repeatsBoard } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import { formatDateTime } from "@/lib/time";
import { AiPanel } from "@/features/ai/components/ai-grade-panel";
import type { AiFeedback } from "@/features/ai/schemas";
import { aiGradeExamItemAction, createExamAction, rateExamItemAction } from "../actions";
import { weightedScore, type ExamConfig } from "../schemas";
import type { ExamJudging, ExamResultItem } from "../service";
import { ExamJudgingNotice } from "./exam-judging";
import { noteStudy } from "@/features/rewards/signal";

type Exam = {
  id: string;
  title: string;
  config: ExamConfig;
  submittedAt: Date | null;
  autoSubmitted: boolean;
  elapsedMs: number | null;
  items: ExamResultItem[];
  /** The judge service is going over the coding answers. */
  judging: ExamJudging | null;
};

type Filter = "all" | "wrong" | "pending";

function status(i: ExamResultItem): { label: string; tone: "good" | "hard" | "again" | "pending" } {
  if (!isAnswered(i.response)) return { label: "未作答", tone: "again" };
  if (i.isCorrect === true) return { label: "正确", tone: "good" };
  if (i.isCorrect === false) return (i.score ?? 0) > 0 ? { label: `部分正确 ${Math.round((i.score ?? 0) * 100)}%`, tone: "hard" } : { label: "错误", tone: "again" };
  if (i.selfRating) return { label: `自评：${RATING_LABEL[i.selfRating]}`, tone: i.selfRating === "good" ? "good" : i.selfRating === "hard" ? "hard" : "again" };
  return { label: "待自评", tone: "pending" };
}

const isWrong = (i: ExamResultItem) => i.isCorrect === false || i.selfRating === "again";

/** Score breakdown as labelled bars (one hue; the number is always shown as text). */
function Breakdown({ title, rows }: { title: string; rows: { key: string; label: string; n: number; pct: number | null; href?: string }[] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <h3 className="mb-3 text-meta font-semibold tracking-wide text-ink-3">{title}</h3>
      <ul className="space-y-2.5">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,7rem)_1fr_3rem] items-center gap-3 text-sm">
            {r.href ? (
              <Link href={r.href} className="truncate hover:text-pine">
                {r.label}
              </Link>
            ) : (
              <span className="truncate">{r.label}</span>
            )}
            <FillBar value={(r.pct ?? 0) / 100} index={i} className="h-2.5" />
            <span className="tabular text-right text-ink-2">{r.pct === null ? "—" : `${r.pct}%`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ExamResult({ exam, timezone, aiEnabled, challengeHref, judgeable = [] }: { exam: Exam; timezone: string; aiEnabled: boolean; /** A 每周挑战 attempt: back to it instead of a retake. */ challengeHref?: string; /** Items without a grade that the judge service can go over. */ judgeable?: string[] }) {
  const router = useRouter();
  const [ratings, setRatings] = useState<Record<string, Rating | null>>(() => Object.fromEntries(exam.items.map((i) => [i.id, i.selfRating])));
  const [ai, setAi] = useState<Record<string, AiFeedback | null>>(() => Object.fromEntries(exam.items.map((i) => [i.id, i.aiFeedback])));
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [retaking, startRetake] = useTransition();
  const items = useMemo(() => exam.items.map((i) => ({ ...i, selfRating: ratings[i.id] ?? null, score: isObjective(i.type) || i.isCorrect !== null ? i.score : ratings[i.id] ? { again: 0, hard: 0.5, good: 1 }[ratings[i.id]!] : null })), [exam.items, ratings]);
  const accuracy = computeAccuracy(items.map((i) => ({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.selfRating, counted: true })));
  const weighted = weightedScore(exam.config, items);
  // While the judge is at work its answers wait for it, not for a self-rating.
  const judging = new Set(exam.judging && !exam.judging.stopped ? judgeable : []);
  const pending = items.filter((i) => i.isCorrect === null && !i.selfRating && !judging.has(i.id));
  const wrong: ReviewItem[] = items.filter(isWrong).map((i) => ({
    questionId: i.questionId,
    type: i.type,
    prompt: i.prompt,
    topicId: i.topicId,
    topicName: i.topicName,
    knowledge: i.knowledge,
    note: status(i).label,
  }));

  const mastery = masteryGroups(
    items.map((i) => ({
      questionId: i.questionId,
      prompt: i.title || i.prompt,
      topicId: i.topicId,
      topicName: i.topicName,
      topicColor: i.topicColor,
      tags: i.tags,
      knowledge: i.knowledge,
      score: itemScore({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.selfRating, counted: true }),
      wrong: isWrong(i),
    })),
  );
  // A wrong question from the summary: the review below shows wrong answers only, at that one.
  const openWrong = (questionId: string) => {
    setFilter("wrong");
    setTimeout(() => {
      const el = document.getElementById(`exam-item-${questionId}`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
      el?.classList.add("zl-flash");
      setTimeout(() => el?.classList.remove("zl-flash"), 1600);
    }, 60);
  };
  const pct = (list: typeof items) => {
    const a = computeAccuracy(list.map((i) => ({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.selfRating, counted: true })));
    return a.accuracy === null ? null : Math.round(a.accuracy * 100);
  };
  const byType = QUESTION_TYPES.filter((t) => items.some((i) => i.type === t)).map((t) => {
    const list = items.filter((i) => i.type === t);
    return { key: t, label: `${TYPE_LABEL[t]} · ${list.length}`, n: list.length, pct: pct(list) };
  });
  async function rate(itemId: string, r: Rating) {
    setSaving(itemId);
    setError(null);
    const res = await callAction(() => rateExamItemAction({ examId: exam.id, itemId, rating: r }));
    setSaving(null);
    if (res.ok) {
      setRatings((x) => ({ ...x, [itemId]: r }));
      noteStudy();
    }
    else setError(res.message);
  }

  async function requestAi(itemId: string) {
    setAiBusy(itemId);
    setError(null);
    const res = await callAction(() => aiGradeExamItemAction({ examId: exam.id, itemId }));
    setAiBusy(null);
    if (res.ok) setAi((x) => ({ ...x, [itemId]: res.data }));
    else setError(res.message);
  }

  const shown = items.filter((i) => (filter === "wrong" ? isWrong(i) : filter === "pending" ? i.isCorrect === null && !i.selfRating && !judging.has(i.id) : true));

  return (
    <ResultReport
      title={exam.title}
      subtitle={
        <>
          已交卷{exam.submittedAt && ` · ${formatDateTime(exam.submittedAt, timezone)}`}
          {exam.autoSubmitted && " · 时间到自动交卷"} · 共 {items.length} 道
          {judging.size > 0 && (
            <>
              {" · "}
              <span className="whitespace-nowrap font-semibold text-pine">判完出分</span>
            </>
          )}
          {weighted.ratio === null && pending.length > 0 && !judging.size && (
            <>
              {" · "}
              <span className="font-semibold text-ink">得分待自评</span>
            </>
          )}
          {weighted.ratio !== null && !judging.size && (
            <>
              {" · "}
              <span className="font-semibold text-ink">
                得分 {Math.round(weighted.ratio * 100)} / 100
              </span>
              <span className="text-ink-3">（{Math.round(weighted.got * 10) / 10} / {weighted.max} 分{weighted.pending ? `，${weighted.pending} 分待自评` : ""}）</span>
            </>
          )}
        </>
      }
      accuracy={accuracy}
      elapsedMs={exam.elapsedMs}
      seed={exam.id}
      wrong={wrong}
      mastery={mastery}
      onOpenWrong={openWrong}
      unanswered={items.filter((i) => !isAnswered(i.response)).length}
      pendingSelf={pending.length}
      judging={judging.size}
      scored
      extra={
        <>
          <ExamJudgingNotice examId={exam.id} judging={exam.judging} judgeable={judgeable.filter((id) => !ratings[id]).length} />
          {pending.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter("pending");
                document.getElementById("review")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="mt-4 flex w-full items-center justify-between rounded-2xl border border-pine/20 bg-pine-soft/60 px-4 py-3 text-left text-sm text-pine hover:bg-pine-soft"
            >
              <span>还有 {pending.length} 道问答 / 编程题等你对照参考答案自评，完成后计入成绩</span>
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </button>
          )}
          <div className="mt-6">
            <Breakdown title="按题型" rows={byType} />
          </div>
        </>
      }
      actions={
        <>
          {challengeHref ? (
            <Link href={challengeHref} className={buttonClass("primary", "lg", "w-full")}>
              <Zap className="size-4" aria-hidden="true" />
              回到每周挑战，看本周对比
            </Link>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              loading={retaking}
              onClick={() =>
                startRetake(async () => {
                  const res = await callAction(() => createExamAction({ ...exam.config, title: exam.title }));
                  if (res.ok) router.push(`/exams/${res.data.examId}`);
                  else setError(res.message);
                })
              }
            >
              {!retaking && <RotateCcw className="size-4" aria-hidden="true" />}
              同样范围再考一次
            </Button>
          )}
          {wrong.length > 0 ? (
            <PracticeTheseButton questionIds={wrong.map((w) => w.questionId)} label={`立即重练 ${wrong.length} 道错题`} size="lg" className="w-full" icon="retry" />
          ) : (
            <Link href="/exams" className={buttonClass("secondary", "lg", "w-full")}>
              <ListChecks className="size-4" aria-hidden="true" />
              考试记录
            </Link>
          )}
          <ShareResultButton kind="exam" id={exam.id} className="w-full" />
        </>
      }
    >
      <section id="review" className="mt-12 scroll-mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">逐题解析</h2>
          <Segmented
            aria-label="筛选"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `全部 ${items.length}` },
              { value: "wrong", label: `错题 ${items.filter(isWrong).length}` },
              { value: "pending", label: `待自评 ${pending.length}` },
            ]}
          />
        </div>
        {error && <p className="mb-3 rounded-xl bg-again-soft px-3 py-2 text-sm text-again" role="alert">{error}</p>}
        <ol className="space-y-4">
          {shown.map((i) => {
            const st = judging.has(i.id) ? { label: "判题中", tone: "pending" as const } : status(i);
            const objective = isObjective(i.type);
            const r = i.response;
            return (
              <li key={i.id} id={`exam-item-${i.questionId}`} className="scroll-mt-6 rounded-card border border-line bg-surface p-5 shadow-soft transition-shadow sm:p-6">
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="tabular font-semibold text-ink-2">第 {i.position} 题</span>
                  <Badge tone="outline">{TYPE_LABEL[i.type]}</Badge>
                  {i.topicName && <Badge tone="pine">{i.topicName}</Badge>}
                  <span
                    className={clsx(
                      "ml-auto shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
                      st.tone === "good" && "bg-good-soft text-good",
                      st.tone === "hard" && "bg-hard-soft text-hard",
                      st.tone === "again" && "bg-again-soft text-again",
                      st.tone === "pending" && "bg-pine-soft text-pine",
                    )}
                  >
                    {st.label}
                  </span>
                </div>
                <div className="text-lead font-semibold leading-relaxed">
                  <Markdown className="prose-question">{i.prompt}</Markdown>
                </div>
                <div className="mt-4">
                  {objective ? (
                    <AnswerInput question={answerShape(i.type, i.options, i.answerKey)} value={r} onChange={() => {}} disabled reveal={{ key: i.answerKey }} idPrefix={`res-${i.id}`} />
                  ) : (
                    <div className="rounded-2xl bg-paper-2/60 p-4">
                      <div className="mb-1.5 text-xs font-medium text-ink-3">你的回答</div>
                      {!isAnswered(r) ? (
                        <p className="text-sm text-ink-3">（未作答）</p>
                      ) : r?.kind === "code" ? (
                        <Markdown>{"```" + (r.language ?? "") + "\n" + r.code + "\n```"}</Markdown>
                      ) : r?.kind === "design" ? (
                        <DesignAnswer value={r} />
                      ) : (
                        <p className="text-body whitespace-pre-wrap">{r?.kind === "text" ? r.text : ""}</p>
                      )}
                    </div>
                  )}
                  {i.type === "coding" && i.judgeResult && <JudgeSummary detail={i.judgeResult} style={(i.answerKey as CodingKey | null)?.style} />}
                </div>
                <Disclosure className="mt-4" summaryClassName="text-sm font-medium text-pine" defaultOpen={isWrong(i) || !objective} summary={<>{objective ? "解析" : "参考答案与要点"}</>}>
                  <div className="mt-3 space-y-4">
                    {i.keyPointsMd.trim() && (
                      <div className="rounded-2xl border border-pine/15 bg-pine-soft/40 p-4">
                        <div className="mb-1 text-xs font-semibold text-pine">核心要点</div>
                        <Markdown>{i.keyPointsMd}</Markdown>
                      </div>
                    )}
                    {i.type === "design" && <AnswerKeyView type={i.type} options={null} answerKey={i.answerKey} />}
                    {!repeatsBoard(i) && <Markdown>{i.answerMd}</Markdown>}
                    {i.pitfallsMd.trim() && (
                      <div className="rounded-2xl border border-hard/20 bg-hard-soft/50 p-4">
                        <div className="mb-1 text-xs font-semibold text-hard">易错提醒</div>
                        <Markdown>{i.pitfallsMd}</Markdown>
                      </div>
                    )}
                  </div>
                </Disclosure>
                {!objective && isAnswered(r) && i.isCorrect === null && !judging.has(i.id) && (
                  <div className="mt-5">
                    <p className="mb-3 text-sm text-ink-2">
                      对照参考答案，你的掌握程度？{i.selfRating && <span className="text-ink-3">（已选「{RATING_LABEL[i.selfRating]}」，可修改）</span>}
                    </p>
                    <RatingButtons onRate={(x) => rate(i.id, x)} saving={saving === i.id ? (i.selfRating ?? "pending") : null} shortcuts={false} suggested={ai[i.id]?.suggestion ?? null} />
                    <AiPanel enabled={aiEnabled} feedback={ai[i.id] ?? null} busy={aiBusy === i.id} onRequest={() => requestAi(i.id)} byPoint={i.type === "design"} />
                  </div>
                )}
                {i.knowledge.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {i.knowledge.map((k) => (
                      <Link key={k.id} href={`/knowledge/${k.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-pine-soft/60 px-2.5 text-sm text-pine hover:bg-pine-soft">
                        <BookOpen className="size-3.5" aria-hidden="true" />
                        {k.title}
                      </Link>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </ResultReport>
  );
}

/**
 * How a coding answer was judged: the verdict over every case, and — only when it failed a public
 * sample — that sample with its expected and actual output compared (hidden cases stay hidden).
 */
function JudgeSummary({ detail, style }: { detail: JudgeDetail; style?: CodingStyle }) {
  const ok = detail.verdict === "AC";
  return (
    <div className="mt-3 space-y-2">
      <p className={clsx("flex flex-wrap items-center gap-x-2 text-sm font-medium", ok ? "text-good" : "text-again")} role="status">
        判题：{VERDICT_LABEL[detail.verdict]} · 通过 {detail.passed} / {detail.total}
        <span className="text-xs font-normal text-ink-3">{detail.by === "server" ? "判题服务评测全部用例" : "浏览器评测全部用例"}</span>
      </p>
      {detail.sample && (
        <CaseResults
          title="未通过的样例"
          style={style}
          results={[{ label: `样例 ${detail.sample.index + 1}`, verdict: detail.sample.verdict, input: detail.sample.input, expected: detail.sample.expected, actual: detail.sample.actual, message: detail.sample.message, open: true }]}
          summary={<span className="text-again">{VERDICT_LABEL[detail.sample.verdict]}</span>}
        />
      )}
    </div>
  );
}
