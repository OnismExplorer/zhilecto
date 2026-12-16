"use client";

import { Checkbox, Segmented } from "@/components/ui/choice";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { MultiSelect } from "@/components/ui/multi-select";
import { callAction } from "@/lib/result";
import { startInterviewAction } from "../actions";

export function InterviewStart({ topics, plans = [], ai = false }: { topics: { id: string; name: string; count: number }[]; plans?: { id: string; name: string }[]; ai?: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"voice" | "text">("voice");
  const [count, setCount] = useState("5");
  const [limit, setLimit] = useState("180");
  const [scope, setScope] = useState<string[]>([]);
  const [starred, setStarred] = useState(false);
  const [followups, setFollowups] = useState(ai);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
      <h2 className="zl-section-title font-semibold">开始一场</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="作答方式" htmlFor="iv-mode">
          <Segmented
            id="iv-mode"
            aria-label="作答方式"
            grid="grid-cols-2"
            value={mode}
            onChange={setMode}
            options={[
              { value: "voice", label: "语音" },
              { value: "text", label: "文字" },
            ]}
          />
        </Field>
        <Field label="题数" htmlFor="iv-count">
          <Select id="iv-count" value={count} onChange={(e) => setCount(e.target.value)}>
            {["3", "5", "8", "10", "15"].map((n) => (
              <option key={n} value={n}>
                {n} 道
              </option>
            ))}
          </Select>
        </Field>
        <Field label="每题时限" htmlFor="iv-limit">
          <Select id="iv-limit" clearable value={limit} onChange={(e) => setLimit(e.target.value)}>
            <option value="">不限时</option>
            <option value="60">1 分钟</option>
            <option value="120">2 分钟</option>
            <option value="180">3 分钟</option>
            <option value="300">5 分钟</option>
          </Select>
        </Field>
        <Field label="范围" htmlFor="iv-topic">
          <MultiSelect
            id="iv-topic"
            aria-label="范围"
            unit="个范围"
            placeholder="全部专题"
            values={scope}
            onChange={setScope}
            options={[
              ...plans.map((p) => ({ value: `plan:${p.id}`, label: `学习计划：${p.name}` })),
              ...topics.map((t) => ({ value: t.id, label: t.name, hint: t.count })),
            ]}
          />
        </Field>
      </div>
      <div className="mt-4 space-y-3">
        <Checkbox checked={starred} onChange={setStarred} label="只从收藏的题中抽取" />
        {ai && (
          <Checkbox
            checked={followups}
            onChange={setFollowups}
            label="AI 面试官追问"
            description="答完一题后，AI 像真实面试官一样根据你的回答追问最多两轮，再给出这道题的表现总结。"
          />
        )}
      </div>
      {mode === "voice" && <p className="mt-3 text-xs text-ink-3">录音只保存在你的账号中（附件），可随时删除。浏览器支持时会自动生成文字稿，语音识别由浏览器提供。</p>}
      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}
      <Button
        className="mt-5"
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() =>
              startInterviewAction({ mode, count, secondsPerQuestion: limit ? Number(limit) : null, topics: scope.filter((s) => !s.startsWith("plan:")), plans: scope.filter((s) => s.startsWith("plan:")).map((s) => s.slice(5)), starred, aiFollowups: ai && followups }),
            );
            if (res.ok) router.push(`/interview/${res.data.id}`);
            else setError(res.message);
          })
        }
      >
        开始模拟面试
      </Button>
    </section>
  );
}
