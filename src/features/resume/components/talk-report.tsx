"use client";

import { BookPlus, Check, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Disclosure } from "@/components/ui/disclosure";
import { useToast } from "@/components/ui/toast";
import { DraftCard } from "@/features/ai/components/draft-inbox";
import { PointLists } from "@/features/interview/components/conversation";
import { callAction } from "@/lib/result";
import { deleteTalkAction, draftTalkAction } from "../actions";
import type { TalkDraft } from "../service";
import { answered, PROJECT_TOPIC, type Talk } from "../shared";

/** After the conversation: how it went, a better answer to every question, and keeping them. */
export function TalkReportView({ talk, draft }: { talk: Pick<Talk, "id" | "title" | "turns" | "report">; draft: { state: "none" | "done" } | { state: "pending"; draft: TalkDraft } }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [saving, save] = useTransition();
  const [deleting, remove] = useTransition();
  const { report } = talk;
  const better = new Map(report?.answers.map((a) => [a.n, a]));
  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-title font-semibold tracking-tight">这场深挖的总结</h1>
        <p className="mt-2 text-ink-3">
          {talk.title} · 回答 {answered(talk.turns)} / {talk.turns.length} 问
        </p>
      </div>
      {report ? (
        <section className="animate-reveal rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6" aria-label="总体表现">
          <h2 className="text-meta font-semibold tracking-wide text-pine">总体表现</h2>
          <p className="mt-2 text-body leading-relaxed">{report.summary}</p>
          <PointLists
            lists={[
              { title: "讲得好", tone: "text-good", items: report.strengths },
              { title: "可以补上", tone: "text-hard", items: report.gaps },
            ]}
          />
          {report.risks.length > 0 && (
            <Alert tone="warning" className="mt-4" title="简历里经不起追问的说法">
              <ul className="space-y-1">
                {report.risks.map((r, i) => (
                  <li key={i}>· {r}</li>
                ))}
              </ul>
            </Alert>
          )}
          <p className="mt-4 text-2xs text-ink-3">由 AI 根据你的回答生成，可能有误；「【补充：……】」处请填上真实情况。</p>
        </section>
      ) : (
        <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">没有回答过问题，所以没有总结。</p>
      )}
      {talk.turns.length > 0 && (
        <ol className="space-y-4" aria-label="问答">
          {talk.turns.map((t, i) => {
            const b = better.get(i + 1);
            return (
              <li key={i} className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                  <span className="tabular font-medium text-ink-2">第 {i + 1} 问</span>
                  {t.dig && <Badge tone="outline">追问</Badge>}
                  {t.status === "skipped" && <Badge tone="outline">已跳过</Badge>}
                </div>
                <p className="text-lead font-semibold leading-relaxed">{t.prompt}</p>
                {t.answer && <p className="mt-3 rounded-xl bg-paper-2/70 px-4 py-3 text-body leading-relaxed break-words whitespace-pre-wrap text-ink-2">{t.answer}</p>}
                {b && (
                  <Disclosure summary="更好的答法" className="mt-3">
                    <div className="space-y-4">
                      {b.points.trim() && (
                        <div className="rounded-xl border border-pine/15 p-4">
                          <Markdown>{b.points}</Markdown>
                        </div>
                      )}
                      {b.answer.trim() && (
                        <div className="rounded-xl border border-line p-4">
                          <Markdown>{b.answer}</Markdown>
                        </div>
                      )}
                    </div>
                  </Disclosure>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {report && draft.state === "pending" && (
        <section className="space-y-3" aria-label="存进题库">
          <p className="text-sm text-ink-3">补上空缺、去掉不需要的，再加入题库。暂时不处理也没关系，它会留在「AI 助手 → 待确认草稿」里。</p>
          <ul>
            <DraftCard draft={draft.draft} onDone={(n) => toast(n ? { tone: "success", title: `已加入题库 ${n} 道`, description: `在「${PROJECT_TOPIC}」专题里，会按计划安排复习。` } : { tone: "info", title: "已丢弃这份草稿" })} />
          </ul>
        </section>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        {report && draft.state === "none" && (
          <Button
            variant="primary"
            loading={saving}
            onClick={() =>
              save(async () => {
                setError(null);
                const res = await callAction(() => draftTalkAction(talk.id));
                if (res.ok) router.refresh();
                else setError(res.message);
              })
            }
          >
            {!saving && <BookPlus className="size-4" aria-hidden="true" />}
            把这些问题存进题库
          </Button>
        )}
        {draft.state === "done" && (
          <span className="inline-flex items-center gap-1.5 text-sm text-ink-3">
            <Check className="size-4 text-pine" aria-hidden="true" />
            问题已经处理过
          </span>
        )}
        <Link href="/interview/resume" className={buttonClass("secondary")}>
          再来一场
        </Link>
        <Button
          variant="danger"
          loading={deleting}
          onClick={async () => {
            if (!(await confirm({ title: "删除这场记录？", description: "问答和总结会被删除，已经存进题库的题不受影响。", confirmText: "删除", tone: "danger" }))) return;
            remove(async () => {
              const res = await callAction(() => deleteTalkAction(talk.id));
              if (res.ok) router.push("/interview/resume");
              else setError(res.message);
            });
          }}
        >
          {!deleting && <Trash2 className="size-4" aria-hidden="true" />}
          删除记录
        </Button>
      </div>
    </div>
  );
}
