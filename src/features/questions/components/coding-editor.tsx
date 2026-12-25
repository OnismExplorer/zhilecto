"use client";

import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox, RadioCards } from "@/components/ui/choice";
import { Field, Select } from "@/components/ui/field";
import { CODING_LANGUAGES } from "@/lib/question-types";
import { LANGUAGE_LABEL, languagesFor, STYLE_LABEL } from "@/lib/coding-languages";
import { CODING_STYLES, type CallRules, type CodingStyle, type SqlDialect } from "@/lib/coding-task";
import { signatureSchema, suggestSignature } from "@/lib/coding-signature";
import { EMPTY_QUESTION, type QuestionFormValues } from "../form-values";
import { CaseManager } from "./case-manager";
import { CheckerEditor } from "./checker-editor";
import { SignatureEditor } from "./signature-editor";

const STYLE_HINT: Record<CodingStyle, string> = {
  stdio: "程序读取标准输入、打印答案；用例是输入和期望输出。",
  function: "只写函数（前端手写题、LeetCode 核心代码）。用例的输入是一次调用，如 debounce 的测试可以写成异步函数；期望输出是返回值的 JSON。",
  sql: "每个用例的输入是建表和数据（CREATE TABLE / INSERT），期望输出是查询结果，每行一条、列用制表符分隔。每个用例都在一个全新的沙箱数据库中运行，与网站数据库完全隔离。",
};
const DIALECTS: { value: SqlDialect; label: string; description: string }[] = [
  { value: "sqlite", label: "SQLite", description: "在作答者的浏览器中运行，首次加载约 1 MB" },
  { value: "postgres", label: "PostgreSQL", description: "在作答者的浏览器中运行，首次加载约 5 MB" },
  { value: "mysql", label: "MySQL 8", description: "在判题服务中运行；没有配置判题服务时只能自评" },
];

/** `context` supplies the statement and answer when the form keeps them outside `values` (question banks). */
export function CodingEditor({ values, onChange, errors, context }: { values: QuestionFormValues; onChange: (v: QuestionFormValues) => void; errors: Record<string, string>; context?: { title?: string; prompt: string; answerMd: string } }) {
  const v = { ...EMPTY_QUESTION, ...values };
  const text = { title: v.title, prompt: v.prompt, answerMd: v.answerMd, ...context };
  const set = <K extends keyof QuestionFormValues>(key: K, value: QuestionFormValues[K]) => onChange({ ...v, [key]: value });
  const rules: CallRules = { style: v.codingStyle, signature: v.codingStyle === "function" ? (v.codingSignature ?? undefined) : undefined, sqlDialect: v.codingSqlDialect };
  const languages = languagesFor(rules, CODING_LANGUAGES);
  // A signature still being written is not used yet.
  const ready = rules.signature && !signatureSchema.safeParse(rules.signature).success ? { ...rules, signature: undefined } : rules;
  // Switching the style keeps a default language it supports.
  const setStyle = (style: CodingStyle) => {
    const allowed = languagesFor({ ...rules, style, signature: v.codingSignature ?? undefined }, CODING_LANGUAGES);
    onChange({ ...v, codingStyle: style, codingLanguage: allowed.includes(v.codingLanguage) ? v.codingLanguage : allowed[0], ...(style !== "stdio" && v.codingComparison === "checker" ? { codingComparison: "tokens" } : {}) });
  };
  return <section className="space-y-5" aria-label="编程判题设置">
    <Field label="作答方式" htmlFor="coding-style" hint={STYLE_HINT[v.codingStyle]}><Select id="coding-style" value={v.codingStyle} onChange={(e) => setStyle(e.target.value as CodingStyle)}>{CODING_STYLES.map((s) => <option key={s} value={s}>{STYLE_LABEL[s]}</option>)}</Select></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="默认语言" htmlFor="coding-lang" hint={v.codingStyle === "stdio" ? "作答时可以换成任意语言；初始代码属于默认语言。" : v.codingStyle === "sql" ? "SQL 题只用 SQL 作答。" : "作答时可以在支持的语言之间切换；初始代码属于默认语言。"}><Select id="coding-lang" value={v.codingLanguage} onChange={(e) => set("codingLanguage", e.target.value as QuestionFormValues["codingLanguage"])}>{languages.map((l) => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}</Select></Field>
      <Field label="判分模式" htmlFor="coding-mode" hint="ACM 全部通过得分；OI 按通过用例比例得分。"><Select id="coding-mode" value={v.codingMode} onChange={(e) => set("codingMode", e.target.value as "acm" | "oi")}><option value="acm">ACM · 全部通过</option><option value="oi">OI · 部分得分</option></Select></Field>
      <Field label="时间限制（毫秒 / 用例）" htmlFor="coding-time" hint="100–10000 ms，编译时间另计。"><NumberField id="coding-time" min={100} max={10000} step={100} value={v.codingTimeLimitMs} onChange={(n) => set("codingTimeLimitMs", n)} suffix="ms" /></Field>
      <Field label="内存限制（MiB）" htmlFor="coding-memory" hint="16–500 MiB；Java 等运行时也占用内存。"><NumberField id="coding-memory" min={16} max={500} step={16} value={v.codingMemoryLimitMb} onChange={(n) => set("codingMemoryLimitMb", n)} suffix="MiB" /></Field>
    </div>
    {v.codingStyle === "stdio" ? (
      <>
        <Field label="输出比较方式" htmlFor="coding-comparison" error={errors.answerKey}><Select id="coding-comparison" value={v.codingComparison} onChange={(e) => set("codingComparison", e.target.value as QuestionFormValues["codingComparison"])}><option value="tokens">忽略空白差异，逐项比较</option><option value="trim-end">忽略末尾空白</option><option value="exact">精确比较（统一换行）</option><option value="checker">自定义判题程序（多解、浮点误差等）</option></Select></Field>
        {v.codingComparison === "checker" && <CheckerEditor value={v.codingChecker} onChange={(c) => set("codingChecker", c)} />}
      </>
    ) : v.codingStyle === "sql" ? (
      <>
      <Field label="数据库"><RadioCards aria-label="数据库" columns={3} value={v.codingSqlDialect} onChange={(d) => set("codingSqlDialect", d)} options={DIALECTS} /></Field>
      <Field label="结果顺序" error={errors.answerKey}><Checkbox checked={v.codingSqlOrdered} onChange={(on) => set("codingSqlOrdered", on)} label="结果必须按期望的顺序" description="不勾选时行的顺序不影响判分（没有 ORDER BY 的查询顺序不固定）" /></Field>
      </>
    ) : (
      <>
        <SignatureEditor
          value={v.codingSignature}
          language={v.codingLanguage}
          suggest={() => suggestSignature(v.codingSamples[0] ?? v.judgeCases[0], v.codingStarter)}
          onChange={(codingSignature) => onChange({ ...v, codingSignature, codingLanguage: languagesFor({ ...rules, signature: codingSignature ?? undefined }, CODING_LANGUAGES).includes(v.codingLanguage) ? v.codingLanguage : "javascript" })}
        />
        {errors.answerKey && <p className="text-sm text-again" role="alert">{errors.answerKey}</p>}
      </>
    )}
    <Field label="初始代码（可选）" htmlFor="coding-starter" hint={v.codingStyle === "function" && v.codingSignature ? "留空时用上面自动生成的代码；填写后替换默认语言的那一份。" : v.codingStyle === "function" ? "写出函数签名，例如 function debounce(fn, wait) {}；作答时只预填代码内容。" : "使用 Markdown 代码块编辑和预览；作答时只预填代码内容。"}><MarkdownEditor id="coding-starter" rows={7} value={v.codingStarter} onChange={(s) => set("codingStarter", s)} images={false} split placeholder={"```" + v.codingLanguage + "\n" + (v.codingLanguage === "sql" ? "-- 在这里编写初始查询" : "// 在这里编写初始代码") + "\n```"} /></Field>
    <CaseManager samples={v.codingSamples} hidden={v.judgeCases} onChange={(codingSamples, judgeCases) => onChange({ ...v, codingSamples, judgeCases })} language={v.codingLanguage} rules={{ ...ready, sqlOrdered: v.codingSqlOrdered, comparison: v.codingComparison, checker: v.codingChecker }} title={text.title ?? ""} prompt={text.prompt} answerMd={text.answerMd} timeLimitMs={v.codingTimeLimitMs} memoryLimitMb={v.codingMemoryLimitMb} error={errors.judgeCases} />
  </section>;
}
