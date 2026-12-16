"use client";

import { AlertTriangle, Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { approveContributionAction, rejectContributionAction } from "../actions";

type Item = {
  id: string;
  contributor: string;
  bankName: string;
  category: string;
  note: string;
  createdAt: string;
  similar: string[];
  payload: { type: QuestionType; prompt: string; keyPointsMd: string; answerMd: string; topicName: string; tagNames: string[]; difficulty: string };
};

/** 投稿审核: one card per contribution — what it says, where it goes, whether the bank has it already. */
export function ReviewQueue({ items }: { items: Item[] }) {
  return (
    <ol className="space-y-5">
      {items.map((c) => (
        <ReviewCard key={c.id} c={c} />
      ))}
    </ol>
  );
}

function ReviewCard({ c }: { c: Item }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const act = (kind: "approve" | "reject") =>
    start(async () => {
      setBusy(kind);
      const res = kind === "approve" ? await callAction(() => approveContributionAction(c.id, note)) : await callAction(() => rejectContributionAction(c.id, note));
      setBusy(null);
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: kind === "approve" ? "已收录，积分已发给投稿人" : "已退回" });
      router.refresh();
    });
  const p = c.payload;
  return (
    <li className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <Badge tone="pine">{c.category ? `${c.category} · ` : ""}{c.bankName}</Badge>
        {p.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[p.type]}</Badge>}
        {p.topicName && <Badge>{p.topicName}</Badge>}
        <span>
          {c.contributor} · {new Date(c.createdAt).toLocaleString("zh-CN")}
        </span>
      </div>
      <div className="mt-3 text-lead font-semibold leading-relaxed">
        <Markdown className="prose-question">{p.prompt}</Markdown>
      </div>
      {c.note && <p className="mt-2 text-sm text-ink-2">投稿人说：{c.note}</p>}
      {c.similar.length > 0 && (
        <div className="mt-3 flex gap-2 rounded-xl border border-hard/20 bg-hard-soft/60 px-3 py-2 text-sm text-hard">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            题库里可能已有相似的题：
            <ul className="mt-1 list-disc pl-4 text-xs text-ink-2">
              {c.similar.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <Disclosure className="mt-3" summaryClassName="text-sm text-pine" summary={<>查看要点与答案</>}>
        <div className="mt-3 space-y-3">
          {p.keyPointsMd.trim() && (
            <div className="rounded-xl border border-pine/15 p-4">
              <Markdown>{p.keyPointsMd}</Markdown>
            </div>
          )}
          <div className="rounded-xl border border-line p-4">
            <Markdown>{p.answerMd}</Markdown>
          </div>
        </div>
      </Disclosure>
      <label className="mt-4 block text-sm font-medium" htmlFor={`review-${c.id}`}>
        审核说明（退回时必填，投稿人能看到）
      </label>
      <Textarea id={`review-${c.id}`} className="mt-1.5" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" loading={busy === "approve" && pending} disabled={pending} onClick={() => act("approve")}>
          <Check className="size-4" aria-hidden="true" />
          收录到题库
        </Button>
        <Button variant="danger" loading={busy === "reject" && pending} disabled={pending || !note.trim()} onClick={() => act("reject")}>
          <X className="size-4" aria-hidden="true" />
          退回
        </Button>
      </div>
    </li>
  );
}
