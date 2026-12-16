"use client";

import { clsx } from "clsx";
import { NumberField } from "@/components/ui/number-field";
import { ClipboardCheck, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { LinkPicker, type PickerItem } from "@/components/forms/link-picker";
import { TypePicker, useTypeSelection } from "@/components/content/type-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { Disclosure } from "@/components/ui/disclosure";
import { ChoiceChips, Segmented, ToggleChip } from "@/components/ui/choice";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { searchKnowledgeAction } from "@/features/knowledge/actions";
import { createExamAction, examPoolAction } from "../actions";
import { EXAM_COUNTS, EXAM_DURATIONS, MAX_EXAM_QUESTIONS, type ExamConfig } from "../schemas";
import { TaxonomyMultiPicker } from "@/components/content/taxonomy-picker";
import type { LabelColor } from "@/lib/taxonomy";

type Option = { id: string; name: string; count?: number; color?: LabelColor | null };

async function searchKnowledge(q: string) {
  const res = await searchKnowledgeAction(q);
  return res.ok ? { ok: true as const, data: res.data.map((k) => ({ id: k.id, label: k.title, meta: k.topicName })) } : res;
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Builds an exam from any combination of topics, knowledge items, tags, types and difficulty. */
export function ExamBuilder({
  topics,
  tags,
  initial,
  recent = [],
}: {
  topics: Option[];
  tags: Option[];
  recent?: { id: string; title: string; config: ExamConfig }[];
  initial: { topics: string[]; knowledge: PickerItem[]; source: ExamConfig["source"] };
}) {
  const router = useRouter();
  const { types, setTypes, mobile } = useTypeSelection();
  const [selTopics, setTopics] = useState<string[]>(initial.topics);
  const [knowledge, setKnowledge] = useState<PickerItem[]>(initial.knowledge);
  const [selTags, setTags] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<ExamConfig["difficulty"]>([]);
  const [source, setSource] = useState<ExamConfig["source"]>(initial.source);
  const [count, setCount] = useState(20);
  const [duration, setDuration] = useState<number | null>(30);
  const [points, setPoints] = useState<Partial<Record<QuestionType, number>>>({});
  const [title, setTitle] = useState("");
  const [pool, setPool] = useState<Record<QuestionType, number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const config = useMemo(
    () => ({ title, topics: selTopics, knowledge: knowledge.map((k) => k.id), tags: selTags, types, difficulty, source, count, durationMinutes: duration, points: Object.fromEntries(types.map((t) => [t, points[t] ?? 1])) }),
    [title, selTopics, knowledge, selTags, types, difficulty, source, count, duration, points],
  );
  // The pool depends on the scope only (counts are per type), so type, size and time are left out.
  const scopeKey = JSON.stringify({ topics: selTopics, knowledge: knowledge.map((k) => k.id), tags: selTags, difficulty, source });

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await callAction(() => examPoolAction(JSON.parse(scopeKey)));
      if (cancelled) return;
      if (res.ok) setPool(res.data);
      else setError(res.message);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [scopeKey]);

  const available = pool ? types.reduce((s, t) => s + pool[t], 0) : null;
  const actual = available === null ? count : Math.min(count, available);

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await callAction(() => createExamAction(config));
      if (res.ok) router.push(`/exams/${res.data.examId}`);
      else setError(res.message);
    });
  }

  const loadConfig = (c: ExamConfig) => {
    setTopics(c.topics ?? []);
    setTags(c.tags ?? []);
    setTypes(c.types?.length ? c.types : types);
    setDifficulty(c.difficulty ?? []);
    setSource(c.source ?? "all");
    setCount(c.count ?? 20);
    setDuration(c.durationMinutes ?? null);
    setPoints(c.points ?? {});
    // Knowledge items are kept by id; their titles are not stored in the config.
    if (c.knowledge?.length) setKnowledge(c.knowledge.map((id) => knowledge.find((k) => k.id === id) ?? { id, label: "（历史配置中的知识点）" }));
    else setKnowledge([]);
  };

  return (
    <div className="space-y-8">
      {recent.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm">
          <span className="text-ink-3">载入历史配置</span>
          <Select
            aria-label="载入历史配置"
            value=""
            onChange={(e) => {
              const r = recent.find((x) => x.id === e.target.value);
              if (r) loadConfig(r.config);
            }}
            className="h-9 w-auto! min-w-48 text-sm"
          >
            <option value="">选择一场考试…</option>
            {recent.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </Select>
        </div>
      )}
      {/* Scope and questions side by side on wide screens, so the whole exam is set up in one view. */}
      <div className="grid items-start gap-8 @5xl/page:grid-cols-2">
        <section className="space-y-5 rounded-card border border-line bg-surface p-5 shadow-soft sm:p-6">
          <h2 className="zl-section-title font-semibold">考试范围</h2>
          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">题目来源</legend>
            <Segmented
              aria-label="题目来源"
              value={source}
              onChange={setSource}
              options={[
                { value: "all", label: "全部题目" },
                { value: "wrong", label: "错题本" },
                { value: "starred", label: "收藏" },
              ]}
            />
          </fieldset>
          {topics.length > 0 && (
            <TaxonomyMultiPicker
              label="专题"
              kind="专题"
              options={topics}
              extra={[{ id: "none", name: "未分类" }]}
              value={selTopics}
              onChange={setTopics}
              emptyText="不选即全部专题"
              hint="选中上级专题时包含它的子专题"
            />
          )}
          <Field label="知识点" htmlFor="exam-knowledge" hint="只考与这些知识点关联的题目。">
            <LinkPicker id="exam-knowledge" value={knowledge} onChange={setKnowledge} search={searchKnowledge} placeholder="搜索知识点" emptyHint="没有匹配的知识点" />
          </Field>
          {tags.length > 0 && <TaxonomyMultiPicker label="标签" kind="标签" options={tags} value={selTags} onChange={setTags} emptyText="不限标签" />}
          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">难度</legend>
            <div className="flex flex-wrap gap-2">
              {(["easy", "medium", "hard"] as const).map((d) => (
                <ToggleChip key={d} pressed={difficulty.includes(d)} onChange={() => setDifficulty(toggle(difficulty, d))}>
                  {DIFFICULTY_LABEL[d]}
                </ToggleChip>
              ))}
            </div>
          </fieldset>
        </section>
        <section className="space-y-5 rounded-card border border-line bg-surface p-5 shadow-soft sm:p-6">
          <h2 className="zl-section-title font-semibold">题型与题量</h2>
          <TypePicker value={types} onChange={setTypes} mobile={mobile} counts={pool ?? undefined} />
          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">题量</legend>
            <ChoiceChips aria-label="题量" value={(EXAM_COUNTS as readonly number[]).includes(count) ? count : null} onChange={setCount} options={EXAM_COUNTS.map((n) => ({ value: n, label: `${n} 道` }))}>
              <NumberField min={1} max={MAX_EXAM_QUESTIONS} value={count} onChange={setCount} className="h-9! w-[9.5rem]! text-sm" aria-label="自定义题量" suffix="道" />
            </ChoiceChips>
            <p className={clsx("mt-2.5 text-meta", available === 0 ? "text-again" : "text-ink-3")} aria-live="polite">
              {available === null ? "正在统计可用题目…" : available === 0 ? "当前范围内没有题目，请调整筛选。" : `可用 ${available} 道，本次随机抽取 ${actual} 道。`}
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2.5 flex items-center gap-1.5 text-sm font-medium">
              <Timer className="size-4 text-ink-3" aria-hidden="true" />
              时长
            </legend>
            <ChoiceChips
              aria-label="时长"
              value={duration ?? 0}
              onChange={(m) => setDuration(m === 0 ? null : m)}
              options={[...EXAM_DURATIONS.map((m) => ({ value: m as number, label: `${m} 分钟` })), { value: 0, label: "不限时" }]}
            />
            <p className="mt-2.5 text-meta text-ink-3">倒计时结束会自动交卷，最后一分钟会提醒。作答过程中不显示对错，交卷后统一出成绩。</p>
          </fieldset>
          <Disclosure summary={<>每题分值（默认每题 1 分，成绩按百分制换算）</>}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {types.map((t) => (
                <label key={t} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
                  <span className="text-ink-2">{TYPE_LABEL[t]}</span>
                  <NumberField min={1} max={20} value={points[t] ?? 1} onChange={(n) => setPoints((p) => ({ ...p, [t]: n }))} className="h-9! w-28! pointer-coarse:h-11! pointer-coarse:w-32!" aria-label={`${TYPE_LABEL[t]}每题分值`} suffix="分" />
                </label>
              ))}
            </div>
          </Disclosure>
          <Field label="标题（可选）" htmlFor="exam-title">
            <Input id="exam-title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="留空将按范围自动命名" />
          </Field>
        </section>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex justify-end">
        <Button variant="primary" size="lg" loading={pending} disabled={available === 0} onClick={start} className="w-full sm:w-auto sm:min-w-48">
          {!pending && <ClipboardCheck className="size-4" aria-hidden="true" />}
          开始考试 · {actual} 道
        </Button>
      </div>
    </div>
  );
}
