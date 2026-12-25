"use client";

import { clsx } from "clsx";
import { Checkbox, ChoiceChips, Segmented } from "@/components/ui/choice";
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { Field, Input } from "@/components/ui/field";
import { MAX_BLANKS, MAX_OPTIONS, optionLetter, QUESTION_TYPES, TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { EMPTY_QUESTION, newOptionId, withType, type QuestionFormValues } from "../form-values";
import { OutputEditor } from "./output-editor";

import { Board } from "@/components/board/board";
import { EMPTY_BOARD } from "@/lib/design-board";
import { CodingEditor } from "./coding-editor";

type Props = {
  values: QuestionFormValues;
  onChange: (v: QuestionFormValues) => void;
  errors: Record<string, string>;
  /** Statement and answer when they live outside `values` (question banks). */
  context?: { title?: string; prompt: string; answerMd: string };
};

const TYPE_HINT: Record<QuestionType, string> = {
  essay: "开放回答，看答案后自评；可用 AI 评分作参考。",
  single: "只有一个正确选项。练习和考试中选项顺序会打乱。",
  multiple: "一个或多个正确选项，全部选对才算正确。",
  judge: "判断对错。",
  blank: "在题干中用 ___ 或（ ）标出空位，按空填写答案。",
  coding: "按测试用例判题（标准输入输出、函数模式或 SQL 查询），作答可选语言、反复提交。JavaScript / TypeScript / Python / SQL 可直接在浏览器中判题，其他语言需要判题服务。",
  ordering: "按正确顺序写下各项；练习和考试中会打乱，由学习者拖动排好。",
  output: "给一段代码，让学习者预测它的输出；答案由代码在浏览器中真实运行得出。",
  design: "用组件和连线画出架构，再写设计说明；看答案后按核心要点逐条自评，可用 AI 按要点点评。",
};

/** Question type selector and the type-specific answer editors. */
export function TypeEditor({ values: raw, onChange, errors, context }: Props) {
  // Drafts saved before question types existed lack these fields.
  const v: QuestionFormValues = {
    ...raw,
    options: raw.options ?? [],
    correct: raw.correct ?? [],
    blanks: raw.blanks ?? [""],
    type: raw.type ?? "essay",
  };
  const set = <K extends keyof QuestionFormValues>(k: K, value: QuestionFormValues[K]) => onChange({ ...v, [k]: value });
  const moveOption = (i: number, d: -1 | 1) => {
    const list = [...v.options];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    set("options", list);
  };

  return (
    <div className="space-y-5">
      <Field label="题型" htmlFor="q-type" hint={TYPE_HINT[v.type]}>
        <Segmented
          id="q-type"
          aria-label="题型"
          grid="grid-cols-3"
          value={v.type}
          onChange={(t) => onChange(withType(v, t))}
          options={QUESTION_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
        />
      </Field>

      {(v.type === "single" || v.type === "multiple") && (
        <Field label="选项" htmlFor="opt-0" required hint={v.type === "single" ? "点击字母标记唯一的正确选项；选项支持 Markdown 与代码块。" : "点击字母标记所有正确选项。"} error={errors.options ?? errors.answerKey}>
          <ol className="space-y-3">
            {v.options.map((o, i) => {
              const on = v.correct.includes(o.id);
              return (
                <li key={o.id} className="flex gap-2">
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`${optionLetter(i)} ${on ? "是正确选项" : "设为正确选项"}`}
                    onClick={() =>
                      set("correct", v.type === "single" ? [o.id] : on ? v.correct.filter((c) => c !== o.id) : [...v.correct, o.id])
                    }
                    className={clsx(
                      "mt-1 flex size-9 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold transition-colors",
                      on ? "border-pine bg-pine text-on-pine" : "border-line-strong bg-surface text-ink-2 hover:border-pine/50",
                    )}
                  >
                    {on ? <Check className="size-4" aria-hidden="true" /> : optionLetter(i)}
                  </button>
                  <div className="min-w-0 flex-1">
                    <MarkdownEditor
                      id={`opt-${i}`}
                      rows={2}
                      images={false}
                      value={o.md}
                      onChange={(md) => set("options", v.options.map((x) => (x.id === o.id ? { ...x, md } : x)))}
                      placeholder={`选项 ${optionLetter(i)}`}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <button type="button" disabled={i === 0} onClick={() => moveOption(i, -1)} className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label="上移">
                      <ArrowUp className="size-4" aria-hidden="true" />
                    </button>
                    <button type="button" disabled={i === v.options.length - 1} onClick={() => moveOption(i, 1)} className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label="下移">
                      <ArrowDown className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={v.options.length <= 2}
                      onClick={() => onChange({ ...v, options: v.options.filter((x) => x.id !== o.id), correct: v.correct.filter((c) => c !== o.id) })}
                      className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-again-soft hover:text-again disabled:opacity-30"
                      aria-label={`删除选项 ${optionLetter(i)}`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {v.options.length < MAX_OPTIONS && (
            <button type="button" onClick={() => set("options", [...v.options, { id: newOptionId(), md: "" }])} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-pine hover:bg-pine-soft">
              <Plus className="size-4" aria-hidden="true" />
              添加选项
            </button>
          )}
          <div className="mt-3">
            <Checkbox
              checked={v.optionsFixed ?? false}
              onChange={(on) => set("optionsFixed", on)}
              label="保持选项顺序（不打乱）"
            />
            <p className="mt-1 text-xs text-ink-3">练习和考试默认打乱选项，作答后恢复为这里的顺序，与解析中的字母一致；含「以上都对」等互相引用的选项时自动保持顺序。</p>
          </div>
        </Field>
      )}

      {v.type === "judge" && (
        <Field label="正确答案" htmlFor="judge" required error={errors.answerKey}>
          <ChoiceChips
            aria-label="正确答案"
            className="[&>button]:h-11 [&>button]:px-6"
            value={v.judge === null || v.judge === undefined ? null : String(v.judge)}
            onChange={(val) => set("judge", val === "true")}
            options={[
              { value: "true", label: "正确 ✓" },
              { value: "false", label: "错误 ✗" },
            ]}
          />
        </Field>
      )}

      {v.type === "blank" && (
        <Field label="填空答案" htmlFor="blank-0" required hint="每个空一行；一个空有多种正确写法时用 | 分隔，例如 “三次 | 3 次”。比较时忽略首尾空格与全角半角差异。" error={errors.answerKey}>
          <ol className="space-y-2">
            {v.blanks.map((b, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-sm text-ink-3 tabular">第 {i + 1} 空</span>
                <Input id={`blank-${i}`} value={b} onChange={(e) => set("blanks", v.blanks.map((x, j) => (j === i ? e.target.value : x)))} placeholder="答案 | 其他写法" />
                <button
                  type="button"
                  disabled={v.blanks.length <= 1}
                  onClick={() => set("blanks", v.blanks.filter((_, j) => j !== i))}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-again-soft hover:text-again disabled:opacity-30"
                  aria-label={`删除第 ${i + 1} 空`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            {v.blanks.length < MAX_BLANKS && (
              <button type="button" onClick={() => set("blanks", [...v.blanks, ""])} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-pine hover:bg-pine-soft">
                <Plus className="size-4" aria-hidden="true" />
                添加一空
              </button>
            )}
            <Checkbox checked={!v.blankOrdered} onChange={(on) => set("blankOrdered", !on)} label="不区分答案顺序" description="以任意顺序填入都算对" />
            <Checkbox checked={v.blankCaseSensitive} onChange={(on) => set("blankCaseSensitive", on)} label="区分大小写" />
          </div>
        </Field>
      )}

      {v.type === "coding" && <CodingEditor values={v} onChange={onChange} errors={errors} context={context} />}

      {v.type === "ordering" && (
        <Field label="排序项（按正确顺序）" htmlFor="order-0" required hint="从上到下就是正确顺序，可用箭头调整；作答时会打乱。" error={errors.options ?? errors.answerKey}>
          <ol className="space-y-2">
            {v.options.map((o, i) => (
              <li key={o.id} className="flex items-center gap-2">
                <span className="w-7 shrink-0 text-center text-sm font-semibold text-ink-3 tabular">{i + 1}</span>
                <Input id={`order-${i}`} value={o.md} onChange={(e) => set("options", v.options.map((x) => (x.id === o.id ? { ...x, md: e.target.value } : x)))} placeholder={`第 ${i + 1} 步`} />
                <button type="button" disabled={i === 0} onClick={() => moveOption(i, -1)} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label={`第 ${i + 1} 项上移`}>
                  <ArrowUp className="size-4" aria-hidden="true" />
                </button>
                <button type="button" disabled={i === v.options.length - 1} onClick={() => moveOption(i, 1)} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label={`第 ${i + 1} 项下移`}>
                  <ArrowDown className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={v.options.length <= 2}
                  onClick={() => set("options", v.options.filter((x) => x.id !== o.id))}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-again-soft hover:text-again disabled:opacity-30"
                  aria-label={`删除第 ${i + 1} 项`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          {v.options.length < MAX_OPTIONS && (
            <button type="button" onClick={() => set("options", [...v.options, { id: newOptionId(), md: "" }])} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-pine hover:bg-pine-soft">
              <Plus className="size-4" aria-hidden="true" />
              添加一项
            </button>
          )}
        </Field>
      )}

      {v.type === "output" && <OutputEditor values={{ ...EMPTY_QUESTION, ...v }} onChange={onChange} error={errors.answerKey} />}

      {v.type === "design" && (
        <Field label="参考架构图" htmlFor="design-board" hint="可选：答完后和学习者的图对照。评分看下面的「核心要点」，每行一条。" error={errors.answerKey}>
          <Board id="design-board" value={v.designBoard ?? EMPTY_BOARD} onChange={(b) => set("designBoard", b)} label="参考架构图" invalid={!!errors.answerKey} />
        </Field>
      )}
    </div>
  );
}
