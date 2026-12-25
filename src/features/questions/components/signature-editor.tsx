"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice";
import { Field, Input, Select } from "@/components/ui/field";
import { functionLanguages } from "@/lib/coding-function";
import { LANGUAGE_LABEL } from "@/lib/coding-languages";
import { exampleCall, MAX_PARAMS, RETURN_TYPES, signatureSchema, signatureStarter, TYPE_NOTE, VALUE_TYPES, type ReturnType, type Signature, type ValueType } from "@/lib/coding-signature";
import type { CodingLanguage } from "@/lib/question-types";

const optionText = (t: ReturnType) => (TYPE_NOTE[t] ? `${t} · ${TYPE_NOTE[t]}` : t);

/**
 * The types of a function-style question (函数签名). Turned on, answers can also be written in
 * Java, C++ and Go, and every language starts from code that already has the function in it.
 */
export function SignatureEditor({ value, onChange, suggest, language }: { value: Signature | null; onChange: (s: Signature | null) => void; /** What to start from, read off the question's first case. */ suggest: () => Signature; language: CodingLanguage }) {
  const languages = functionLanguages(value);
  const [shown, setShown] = useState<CodingLanguage | null>(null);
  // Turned off by mistake, it comes back as it was.
  const [kept, setKept] = useState<Signature | null>(null);
  const preview = shown ?? language;
  const checked = value ? signatureSchema.safeParse(value) : null;
  const issue = checked && !checked.success ? checked.error.issues[0] : null;
  const at = (...path: (string | number)[]) => (issue && value?.name && path.join() === issue.path.join() ? issue.message : undefined);
  const setParam = (i: number, p: Partial<Signature["params"][number]>) => value && onChange({ ...value, params: value.params.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  const uses = (node: string) => !!value && [value.returns, ...value.params.map((p) => p.type)].some((t) => t.startsWith(node));

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface-2 p-4" aria-label="函数签名">
      <Switch
        checked={!!value}
        onChange={(on) => {
          if (!on) setKept(value);
          onChange(on ? (kept ?? suggest()) : null);
        }}
        label="声明函数签名"
        description="写明参数和返回值的类型后，还可以用 Java、C++ 和 Go 作答，各语言的初始代码自动生成。不声明时只支持 JavaScript、TypeScript 和 Python。"
      />
      {value && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="函数名" htmlFor="signature-name" error={at("name")}>
              <Input id="signature-name" value={value.name} maxLength={60} spellCheck={false} autoCapitalize="off" className="font-mono" placeholder="twoSum" onChange={(e) => onChange({ ...value, name: e.target.value })} />
            </Field>
            <Field label="返回类型" htmlFor="signature-returns">
              <Select id="signature-returns" value={value.returns} onChange={(e) => onChange({ ...value, returns: e.target.value as ReturnType })}>
                {RETURN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {optionText(t)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">参数</p>
            {value.params.length > 0 && (
              <ul className="space-y-2">
                {value.params.map((p, i) => (
                  <li key={i}>
                    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2.5rem] items-center gap-2">
                      <Input aria-label={`参数 ${i + 1} 的名字`} value={p.name} spellCheck={false} autoCapitalize="off" className="font-mono" placeholder="nums" aria-invalid={!!at("params", i, "name")} onChange={(e) => setParam(i, { name: e.target.value })} />
                      <div className="min-w-0">
                        <Select aria-label={`参数 ${i + 1} 的类型`} value={p.type} onChange={(e) => setParam(i, { type: e.target.value as ValueType })}>
                          {VALUE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {optionText(t)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <Button variant="ghost" size="sm" className="size-10 shrink-0 p-0!" aria-label={`删除参数 ${i + 1}`} onClick={() => onChange({ ...value, params: value.params.filter((_, j) => j !== i) })}>
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                    {at("params", i, "name") && <p className="mt-1 text-xs text-again">{at("params", i, "name")}</p>}
                  </li>
                ))}
              </ul>
            )}
            {value.params.length < MAX_PARAMS && (
              <Button variant="ghost" size="sm" onClick={() => onChange({ ...value, params: [...value.params, { name: "", type: "int" }] })}>
                <Plus className="size-4" aria-hidden="true" />
                添加参数
              </Button>
            )}
            {issue && !issue.path.length && (
              <p role="alert" className="text-sm text-again">
                {issue.message}
              </p>
            )}
          </div>
          {checked?.success && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">自动生成的初始代码</p>
                <Segmented aria-label="查看哪种语言的初始代码" size="sm" value={preview} onChange={setShown} options={languages.map((l) => ({ value: l, label: LANGUAGE_LABEL[l] }))} />
              </div>
              <div className="overflow-hidden rounded-2xl border border-line-strong bg-code-bg">
                <CodeEditor key={preview} id="signature-preview" ariaLabel="初始代码预览" language={preview} value={signatureStarter(preview, checked.data) ?? ""} onChange={() => {}} readOnly className="min-h-28" />
              </div>
              <p className="text-meta leading-relaxed text-ink-3">
                用例的输入写成 <code className="rounded bg-paper-2 px-1 break-all">{exampleCall(checked.data)}</code>
                {value.returns === "void" ? "，期望返回值写第一个参数被改成的样子。" : "，期望返回值写成 JSON。"}
                {uses("ListNode") && "链表写成数组。"}
                {uses("TreeNode") && "二叉树写成按层排列的数组，缺少的节点写 null。"}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
