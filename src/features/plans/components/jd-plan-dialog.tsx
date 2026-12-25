"use client";

import { clsx } from "clsx";
import { FileSearch, RotateCcw, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { useToast } from "@/components/ui/toast";
import { aiJdPlanAction, createJdPlanAction } from "@/features/ai/actions";
import type { JdAnalysis } from "@/features/ai/jd-plan";
import { callAction } from "@/lib/result";

const IMPORTANCE = { core: { label: "核心", cls: "bg-pine text-on-pine" }, important: { label: "重要", cls: "bg-pine-soft text-pine" }, bonus: { label: "加分", cls: "bg-paper-2 text-ink-2" } } as const;

/** What an application (求职进度) already knows; `onCreated` instead of opening the new plan. */
type JdStart = { jd?: string; date?: string; name?: string; onCreated?: (planId: string) => void };

/**
 * 根据岗位描述生成计划: paste a job description; AI lists the skill areas it asks for, mapped onto
 * existing topics with how well the question bank covers them. Keep the areas you want, then the
 * plan is created (new topics as needed) and the suggested interview questions go to the drafts.
 */
export function JdPlanButton({ aiEnabled, label = "根据岗位描述生成", ...given }: { aiEnabled: boolean; label?: string } & JdStart) {
  const [open, setOpen] = useState(false);
  if (!aiEnabled) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <FileSearch className="size-4" aria-hidden="true" />
        {label}
      </Button>
      {open && <JdPlanDialog onClose={() => setOpen(false)} {...given} />}
    </>
  );
}

function JdPlanDialog({ onClose, jd: given = "", date: day = "", name: called, onCreated }: { onClose: () => void } & JdStart) {
  const router = useRouter();
  const toast = useToast();
  const [jd, setJd] = useState(given);
  const [result, setResult] = useState<JdAnalysis | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [date, setDate] = useState(day);
  const [goal, setGoal] = useState(10);
  const [drafts, setDrafts] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function analyse() {
    setError(null);
    start(async () => {
      const res = await callAction(() => aiJdPlanAction({ jd }));
      if (!res.ok) return setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
      setResult(res.data);
      setKeep(new Set(res.data.areas.map((_, i) => i).filter((i) => res.data.areas[i].importance !== "bonus")));
      setName(called ?? res.data.name);
      setRole(res.data.role);
    });
  }

  function create() {
    if (!result) return;
    setError(null);
    const topics = [...new Set(result.areas.filter((_, i) => keep.has(i)).map((a) => a.topic))];
    start(async () => {
      const res = await callAction(() =>
        createJdPlanAction({
          name,
          targetRole: role,
          targetDate: date,
          dailyGoal: goal,
          notes: `${result.summary}\n\n${result.areas.filter((_, i) => keep.has(i)).map((a) => `- ${a.name}（${IMPORTANCE[a.importance].label}）：${a.reason}`).join("\n")}`.slice(0, 2000),
          topics,
          questions: drafts ? result.questions : [],
          model: result.model,
        }),
      );
      if (!res.ok) return setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
      toast({
        tone: "success",
        title: `已创建计划「${name}」`,
        description: res.data.draftId ? `${result.questions.length} 道建议的面试题已放入「AI 助手 → 待确认」。` : undefined,
        ...(res.data.draftId ? { action: { label: "去确认", onClick: () => router.push(`/manage/ai#draft-${res.data.draftId}`) } } : {}),
        duration: 8000,
      });
      onClose();
      if (onCreated) onCreated(res.data.planId);
      else router.push(`/plans/${res.data.planId}`);
    });
  }

  const kept = result ? result.areas.filter((_, i) => keep.has(i)) : [];
  const newTopics = new Set(kept.filter((a) => !a.topicId).map((a) => a.topic));

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title="根据岗位描述生成学习计划"
      description={result ? "勾选要准备的领域。已有专题会直接使用，没有的会新建；题目不足的领域标为缺口。" : "粘贴招聘页上的岗位描述（职责与要求），AI 会拆出需要准备的领域，并对照你的题库看覆盖情况。"}
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={() => setResult(null)} disabled={busy}>
              <RotateCcw className="size-4" aria-hidden="true" />
              重新粘贴
            </Button>
            <Button variant="primary" loading={busy} disabled={!kept.length || !name.trim()} onClick={create}>
              创建计划 · {new Set(kept.map((a) => a.topic)).size} 个专题
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button variant="primary" loading={busy} disabled={jd.trim().length < 30} onClick={analyse}>
              {!busy && <Sparkles className="size-4" aria-hidden="true" />}
              {busy ? "正在分析…" : "AI 分析"}
            </Button>
          </>
        )
      }
    >
      {!result ? (
        <Field label="岗位描述" htmlFor="jd-text" hint={`${jd.trim().length} / 8000 字 · 内容只发送给你配置的模型`}>
          <Textarea id="jd-text" value={jd} maxLength={8000} rows={12} autoFocus onChange={(e) => setJd(e.target.value)} placeholder={"例如：\n岗位职责：负责公司核心产品的前端开发……\n任职要求：熟悉 React 及其生态，了解浏览器渲染原理……"} />
        </Field>
      ) : (
        <div className="space-y-5">
          {result.summary && <p className="rounded-xl bg-paper-2 px-4 py-3 text-sm text-ink-2">{result.summary}</p>}
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line" aria-label="岗位要求的领域">
            {result.areas.map((a, i) => {
              const gap = a.questions < 3;
              return (
                <li key={`${a.name}-${i}`} className={clsx("flex gap-3 px-4 py-3", !keep.has(i) && "opacity-60")}>
                  <Checkbox className="mt-0.5" checked={keep.has(i)} onChange={(on) => setKeep((k) => (on ? new Set([...k, i]) : new Set([...k].filter((x) => x !== i))))} aria-label={`准备 ${a.name}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{a.name}</span>
                      <span className={clsx("shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-2xs font-medium", IMPORTANCE[a.importance].cls)}>{IMPORTANCE[a.importance].label}</span>
                      {gap && <span className="shrink-0 whitespace-nowrap rounded-md bg-again-soft px-1.5 py-0.5 text-2xs font-medium text-again">缺口</span>}
                    </div>
                    <p className="mt-0.5 text-meta text-ink-3">{a.reason}</p>
                    <p className="mt-1 text-xs text-ink-2">
                      → 专题「{a.topic}」
                      {a.topicId ? (
                        <span className="tabular text-ink-3">
                          {" "}
                          · {a.questions} 道题 · 已复习 {a.reviewed}
                          {a.mastery !== null && ` · 熟悉 ${Math.round(a.mastery * 100)}%`}
                        </span>
                      ) : (
                        <span className="text-ink-3"> · 新专题，还没有题目</span>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="计划名称" htmlFor="jd-name">
              <Input id="jd-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="目标岗位" htmlFor="jd-role">
              <Input id="jd-role" value={role} maxLength={60} onChange={(e) => setRole(e.target.value)} />
            </Field>
            <Field label="面试日期（可选）" htmlFor="jd-date">
              <DateField id="jd-date" value={date} onChange={setDate} />
            </Field>
            <Field label="每日自评目标" htmlFor="jd-goal">
              <NumberField id="jd-goal" min={1} max={100} value={goal} onChange={(n) => setGoal(Math.max(1, Math.min(100, n)))} suffix="道" />
            </Field>
          </div>
          {result.questions.length > 0 && (
            <Checkbox checked={drafts} onChange={setDrafts} label={`把 ${result.questions.length} 道建议的面试题放入待确认草稿`} description="针对岗位重点出的问答题，确认后才会加入题库，可用来补齐缺口。" />
          )}
          {newTopics.size > 0 && <p className="text-xs text-ink-3">将新建专题：{[...newTopics].map((t) => `「${t}」`).join("")}</p>}
        </div>
      )}
      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
