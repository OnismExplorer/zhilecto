"use client";

import clsx from "clsx";
import { Flag, Lightbulb, MessagesSquare, Pencil, Sparkles, ThumbsUp, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { deleteSolutionAction, giveUpForSolutionsAction, reportSolutionAction, submitSolutionAction, voteSolutionAction } from "../actions";

type Post = {
  id: string;
  author: string;
  bodyMd: string;
  code: string;
  language: string;
  aiAssisted: boolean;
  anonymous: boolean;
  clear: number;
  clever: number;
  voted: { clear: boolean; clever: boolean };
  mine: boolean;
  status: "pending" | "published" | "hidden" | "rejected";
  reviewNote: string;
  sameCode: number;
  createdAt: string;
};

export type SolutionsData = { enabled: boolean; unlocked: boolean; coding: boolean; count: number; posts: Post[]; mine: Post | null };

const REASONS = ["违法违规", "色情低俗", "广告引流", "辱骂攻击", "抄袭或错误", "其他"] as const;
const STATUS: Record<Post["status"], string> = { pending: "审核中，通过后公开", published: "已公开", hidden: "已隐藏，等待复核", rejected: "未通过审核" };
const SORTS = [
  { key: "clear", label: "写得清楚" },
  { key: "clever", label: "思路巧妙" },
  { key: "new", label: "最新" },
] as const;

function PostBody({ post }: { post: Post }) {
  return (
    <>
      <Markdown className="text-sm">{post.bodyMd}</Markdown>
      {post.code && (
        <pre className="mt-3 overflow-x-auto rounded-xl bg-paper-2 p-3 font-mono text-xs leading-relaxed">
          <code>{post.code}</code>
        </pre>
      )}
    </>
  );
}

function PostCard({ post, questionId }: { post: Post; questionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reporting, setReporting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: true; data?: unknown } | { ok: false; message: string }>, done?: string) =>
    start(async () => {
      setMsg(null);
      const res = await fn();
      if (!res.ok) return setMsg(res.message);
      if (done) setMsg(done);
      router.refresh();
    });
  return (
    <li className="py-5" data-testid="solution-post">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <span className="font-medium text-ink-2">{post.author}</span>
        {post.aiAssisted && (
          <Badge tone="warning">
            <Sparkles className="size-3" aria-hidden="true" />
            含 AI 生成内容
          </Badge>
        )}
        {post.language && <span className="font-mono">{post.language}</span>}
        {post.sameCode > 0 && <span>另有 {post.sameCode} 人写了相同的代码</span>}
      </p>
      <PostBody post={post} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={post.voted.clear ? "primary" : "secondary"} loading={pending} aria-pressed={post.voted.clear} onClick={() => run(() => callAction(() => voteSolutionAction(questionId, post.id, "clear", !post.voted.clear)))}>
          <ThumbsUp className="size-3.5" aria-hidden="true" />
          写得清楚 {post.clear}
        </Button>
        <Button size="sm" variant={post.voted.clever ? "primary" : "secondary"} loading={pending} aria-pressed={post.voted.clever} onClick={() => run(() => callAction(() => voteSolutionAction(questionId, post.id, "clever", !post.voted.clever)))}>
          <Lightbulb className="size-3.5" aria-hidden="true" />
          思路巧妙 {post.clever}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setReporting((r) => !r)} aria-expanded={reporting}>
          <Flag className="size-3.5" aria-hidden="true" />
          举报
        </Button>
      </div>
      {reporting && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="举报原因">
          {REASONS.map((r) => (
            <Button
              key={r}
              size="sm"
              variant="secondary"
              loading={pending}
              onClick={() => {
                setReporting(false);
                run(() => callAction(() => reportSolutionAction(questionId, post.id, r)), "已收到举报，管理员会尽快处理。");
              }}
            >
              {r}
            </Button>
          ))}
        </div>
      )}
      {msg && <p className="mt-2 text-xs text-ink-3">{msg}</p>}
    </li>
  );
}

function SolutionForm({ questionId, coding, mine, onDone }: { questionId: string; coding: boolean; mine: Post | null; onDone: () => void }) {
  const router = useRouter();
  const [bodyMd, setBody] = useState(mine?.bodyMd ?? "");
  const [code, setCode] = useState(mine?.code ?? "");
  const [language, setLanguage] = useState(mine?.language ?? "");
  const [signed, setSigned] = useState(mine ? !mine.anonymous : false);
  const [aiAssisted, setAi] = useState(mine?.aiAssisted ?? false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4 rounded-2xl border border-line bg-surface p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await callAction(() => submitSolutionAction(questionId, { bodyMd, code, language, anonymous: !signed, aiAssisted }));
          if (!res.ok) return setError(res.message);
          onDone();
          router.refresh();
        });
      }}
    >
      <Field label="思路" htmlFor="solution-body" hint="支持 Markdown。讲清楚为什么这样做，比贴答案更有用。">
        <Textarea id="solution-body" rows={6} value={bodyMd} maxLength={5000} onChange={(e) => setBody(e.target.value)} required />
      </Field>
      {coding && (
        <>
          <Field label="代码（可选）" htmlFor="solution-code">
            <Textarea id="solution-code" rows={8} value={code} maxLength={20000} onChange={(e) => setCode(e.target.value)} className="font-mono text-xs" />
          </Field>
          <Field label="语言" htmlFor="solution-lang">
            <Input id="solution-lang" value={language} maxLength={20} onChange={(e) => setLanguage(e.target.value)} placeholder="例如 Python" />
          </Field>
        </>
      )}
      <div className="space-y-2">
        <Checkbox checked={signed} onChange={setSigned} label="署名发布" description="不勾选时显示为「匿名用户」。" />
        <Checkbox checked={aiAssisted} onChange={setAi} label="包含 AI 生成的内容" description="按规定，AI 生成的内容需要标识，发布后会显示「含 AI 生成内容」。" />
      </div>
      <p className="text-xs leading-relaxed text-ink-3">
        发布前会自动检查：违法违规内容、联系方式和站外链接（文档与代码托管网站除外）不能提交，不文明用语会被打码。第一篇题解需要管理员审核后公开。
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={pending}>
          {mine ? "保存修改" : "发布题解"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          取消
        </Button>
      </div>
    </form>
  );
}

/** 题解区 under an official bank's question. */
export function SolutionsPanel({ data: d, questionId, sort }: { data: SolutionsData; questionId: string; sort: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [writing, setWriting] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!d.enabled && !d.count) return null;
  return (
    <section aria-labelledby="solutions-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="solutions-title" className="flex items-center gap-2 font-semibold">
          <MessagesSquare className="size-4 text-pine" aria-hidden="true" />
          题解 <span className="text-sm font-normal text-ink-3">{d.count}</span>
        </h2>
        {d.unlocked && d.posts.length > 1 && (
          <nav aria-label="排序" className="flex gap-1 text-sm">
            {SORTS.map((s) => (
              <Link key={s.key} href={`?sort=${s.key}#solutions-title`} scroll={false} className={clsx("rounded-full px-3 py-1", sort === s.key ? "bg-pine-soft text-pine" : "text-ink-3 hover:bg-wash-2")}>
                {s.label}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {!d.unlocked ? (
        <div className="rounded-2xl border border-dashed border-line-strong p-5 text-sm">
          <p className="text-ink-2">{d.coding ? "通过这道题之后，可以看别人的题解和代码。" : "做过这道题之后，可以看别人的题解。"}</p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            loading={pending}
            onClick={async () => {
              if (!(await confirm({ title: "现在就看题解？", description: "这道题会记为「不会」，加入错题本，之后照常复习。", confirmText: "看题解" }))) return;
              start(async () => {
                const res = await callAction(() => giveUpForSolutionsAction(questionId));
                if (!res.ok) setError(res.message);
                else router.refresh();
              });
            }}
          >
            先看题解
          </Button>
          {error && <p className="mt-2 text-xs text-again">{error}</p>}
        </div>
      ) : (
        <>
          {d.mine && !writing && (
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                <span className="font-medium text-ink-2">我的题解</span>
                <Badge tone={d.mine.status === "published" ? "pine" : "warning"}>{STATUS[d.mine.status]}</Badge>
                {d.mine.reviewNote && <span>{d.mine.reviewNote}</span>}
              </p>
              <PostBody post={d.mine} />
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setWriting(true)}>
                  <Pencil className="size-3.5" aria-hidden="true" />
                  修改
                </Button>
                <Button
                  size="sm"
                  variant="danger-ghost"
                  loading={pending}
                  onClick={async () => {
                    if (!(await confirm({ title: "删除我的题解？", confirmText: "删除", tone: "danger" }))) return;
                    start(async () => {
                      const res = await callAction(() => deleteSolutionAction(questionId, d.mine!.id));
                      if (!res.ok) setError(res.message);
                      else router.refresh();
                    });
                  }}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  删除
                </Button>
              </div>
            </div>
          )}
          {d.enabled && (writing || !d.mine) && (writing ? <SolutionForm questionId={questionId} coding={d.coding} mine={d.mine} onDone={() => setWriting(false)} /> : <Button variant="secondary" onClick={() => setWriting(true)}>写题解</Button>)}
          {d.posts.length ? (
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface px-5">
              {d.posts.map((p) => (
                <PostCard key={p.id} post={p} questionId={questionId} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">还没有别人的题解{d.enabled ? "，来写第一篇吧。" : "。"}</p>
          )}
          {error && <p className="text-xs text-again">{error}</p>}
        </>
      )}
    </section>
  );
}
