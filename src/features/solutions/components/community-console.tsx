"use client";

import { Check, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Field, Select, Textarea } from "@/components/ui/field";
import { CATEGORIES, type Category } from "@/lib/moderation/lexicon";
import { callAction } from "@/lib/result";
import { addTermsAction, decideSolutionAction, removeTermAction, setCommunityAction } from "../actions";

type Result = { ok: true; data?: unknown } | { ok: false; message: string };
const ACTION_LABEL = { block: "拦截", mask: "打码", review: "先审后发" } as const;

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const run = (fn: () => Promise<Result>, ok?: string) =>
    start(async () => {
      setMsg(null);
      const res = await fn();
      if (!res.ok) return setMsg({ tone: "error", text: res.message });
      if (ok) setMsg({ tone: "success", text: ok });
      router.refresh();
    });
  return { pending, msg, run };
}

/** On/off and the link allow list, with what must be in place before turning it on. */
export function CommunitySettings({ enabled, linkAllow }: { enabled: boolean; linkAllow: string }) {
  const { pending, msg, run } = useRun();
  const [allow, setAllow] = useState(linkAllow);
  return (
    <div className="space-y-4">
      <Alert tone="info" title="开放前请确认">
        <ul className="list-disc space-y-1 pl-5">
          <li>网站已完成 ICP 备案。</li>
          <li>新增题解这类跟帖评论功能，已按《具有舆论属性或社会动员能力的互联网信息服务安全评估规定》做过安全评估。</li>
          <li>发帖用户已完成真实身份信息认证（《互联网跟帖评论服务管理规定》：后台实名、前台自愿）。本站目前没有手机号认证，需要另行接入。</li>
          <li>有人负责处理审核队列和举报；发现违法信息时按规定处置、保存记录并向主管部门报告。</li>
        </ul>
      </Alert>
      <Switch checked={enabled} disabled={pending} onChange={(on) => run(() => callAction(() => setCommunityAction({ enabled: on, linkAllow: allow })))} label="开放题解区" description="关闭时，已公开的题解仍然可见，但不能发布新的。" />
      <Field label="额外允许的链接网站" htmlFor="link-allow" hint="每行一个域名，包括它的子域名。文档和代码托管网站（GitHub、MDN、各语言官方文档等）默认允许。">
        <Textarea id="link-allow" rows={3} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="juejin.cn" />
      </Field>
      <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => callAction(() => setCommunityAction({ enabled, linkAllow: allow })), "已保存。")}>
        保存白名单
      </Button>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}

type QueueItem = {
  id: string;
  status: string;
  reviewNote: string;
  authorEmail: string;
  anonymous: boolean;
  aiAssisted: boolean;
  bodyMd: string;
  code: string;
  language: string;
  question: string;
  reports: { reason: string; createdAt: string }[];
};

/** Each kind of queued post: what it is, and what its two buttons do. */
function queueKind(item: QueueItem) {
  const n = item.reports.length;
  if (item.status === "pending") return { badge: "待审核", tone: "warning" as const, keep: "公开", keepDone: "已公开，作者会收到通知。", drop: "下架", note: "下架原因（作者会看到）" };
  if (item.status === "published")
    return { badge: `公开 · 被举报 ${n} 次`, tone: "neutral" as const, keep: `维持公开，清除这 ${n} 条举报`, keepDone: "已维持公开，这轮举报已清除。", drop: "隐藏", note: "隐藏原因（作者会看到）" };
  return { badge: `已隐藏待复核 · 举报 ${n} 次`, tone: "warning" as const, keep: "恢复公开，清除举报", keepDone: "已恢复公开，作者会收到通知。", drop: "下架", note: "下架原因（作者会看到）" };
}

function QueueCard({ item }: { item: QueueItem }) {
  const { pending, msg, run } = useRun();
  const [note, setNote] = useState("");
  const k = queueKind(item);
  return (
    <li className="space-y-3 rounded-2xl border border-line bg-surface p-5" data-testid="queue-item">
      <p className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <Badge tone={k.tone}>{k.badge}</Badge>
        <span>{item.authorEmail}{item.anonymous && "（匿名发布）"}</span>
        {item.aiAssisted && <Badge tone="outline">含 AI 生成内容</Badge>}
      </p>
      {item.status === "published" && <p className="text-xs text-ink-3">举报还没到自动隐藏的次数，这篇题解目前仍对所有人可见。</p>}
      <p className="text-sm text-ink-3">题目：{item.question}</p>
      <Markdown className="text-sm">{item.bodyMd}</Markdown>
      {item.code && (
        <pre className="overflow-x-auto rounded-xl bg-paper-2 p-3 font-mono text-xs">
          <code>{item.code}</code>
        </pre>
      )}
      {item.reports.length > 0 && <p className="text-xs text-ink-3">举报原因：{item.reports.map((r) => r.reason).join("、")}</p>}
      <Textarea rows={2} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={k.note} aria-label={k.note} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={pending} onClick={() => run(() => callAction(() => decideSolutionAction(item.id, "publish")), k.keepDone)}>
          <Check className="size-3.5" aria-hidden="true" />
          {k.keep}
        </Button>
        <Button size="sm" variant="danger" loading={pending} onClick={() => run(() => callAction(() => decideSolutionAction(item.id, "reject", note)))}>
          <X className="size-3.5" aria-hidden="true" />
          {k.drop}
        </Button>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </li>
  );
}

export function ModerationQueue({ items }: { items: QueueItem[] }) {
  if (!items.length) return <p className="text-sm text-ink-3">没有待处理的题解。</p>;
  return (
    <ol className="space-y-4">
      {items.map((i) => (
        <QueueCard key={i.id} item={i} />
      ))}
    </ol>
  );
}

/** The administrators' words: bulk add (one per line), and the list. */
export function TermsEditor({ terms }: { terms: { term: string; category: Category; action: keyof typeof ACTION_LABEL }[] }) {
  const { pending, msg, run } = useRun();
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category>("politics");
  const [action, setAction] = useState<keyof typeof ACTION_LABEL>("block");
  const [filter, setFilter] = useState("");
  const shown = terms.filter((t) => !filter || t.term.includes(filter)).slice(0, 300);
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Field label="添加或导入" htmlFor="terms-text" hint="每行一个词（也可以用逗号分隔），一次最多 20000 个；已有的词会改成这里选的类别和处理方式。">
          <Textarea id="terms-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-3">
          <Select aria-label="类别" value={category} onChange={(e) => setCategory(e.target.value as Category)} className="w-auto!">
            {Object.entries(CATEGORIES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select aria-label="处理方式" value={action} onChange={(e) => setAction(e.target.value as keyof typeof ACTION_LABEL)} className="w-auto!">
            {Object.entries(ACTION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Button
            variant="primary"
            loading={pending}
            onClick={() =>
              run(async () => {
                const res = await callAction(() => addTermsAction({ text, category, action }));
                if (res.ok) setText("");
                return res;
              }, "已添加。")
            }
          >
            添加
          </Button>
        </div>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-medium">管理员词库（{terms.length}）</p>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="查找" aria-label="查找词" className="zl-field h-8 w-40 rounded-lg px-2 text-sm" />
        </div>
        {shown.length ? (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {shown.map((t) => (
              <li key={t.term} className="flex items-center gap-3 px-4 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{t.term}</span>
                <Badge tone="outline">{CATEGORIES[t.category]}</Badge>
                <Badge tone={t.action === "block" ? "warning" : "neutral"}>{ACTION_LABEL[t.action]}</Badge>
                <Button size="sm" variant="danger-ghost" aria-label={`删除 ${t.term}`} loading={pending} onClick={() => run(() => callAction(() => removeTermAction(t.term)))}>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">{terms.length ? "没有匹配的词。" : "还没有添加。内置词库已覆盖色情、赌博、毒品、枪爆、诈骗、暴恐、自残、辱骂和广告引流。"}</p>
        )}
      </div>
    </div>
  );
}
