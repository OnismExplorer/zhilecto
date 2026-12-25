"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { Field, Textarea } from "@/components/ui/field";
import { aiCodingCasesAction } from "@/features/ai/actions";
import { answerCode, formatBytes } from "@/lib/coding-case-files";
import { LANGUAGE_LABEL, languagesFor } from "@/lib/coding-languages";
import { AI_CASE_COUNTS, casesBytes, CODING_LIMITS, type CallRules, type CodingCase } from "@/lib/coding-task";
import { CODING_LANGUAGES, type CodingLanguage } from "@/lib/question-types";
import { callAction } from "@/lib/result";

type Drafted = CodingCase & { note: string };
type Outputs = "compute" | "ai";
const PREVIEW = 8;
const firstLine = (s: string) => s.split("\n").find((l) => l.trim()) ?? "";

/**
 * Drafts hidden test cases with AI from the statement, public samples and the reference answer's
 * code (hidden tests are never sent). Outputs come from running the reference solution afterwards
 * (recommended) or from the model. Cases are previewed and added only when confirmed.
 */
export function CaseAiDialog({
  open,
  onClose,
  ai,
  title,
  prompt,
  answerMd,
  existing,
  rules,
  runnable,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  /** Whether an AI model is available to this account (null while loading). */
  ai: boolean | null;
  title: string;
  prompt: string;
  answerMd: string;
  existing: { samples: CodingCase[]; hidden: CodingCase[] };
  /** How the question is answered: what an input looks like. */
  rules: CallRules;
  /** Languages a reference solution can run in now (browser, plus the judge service). */
  runnable: readonly CodingLanguage[];
  onApply: (cases: CodingCase[], mode: "append" | "replace", compute: boolean) => void;
}) {
  const reference = answerCode(answerMd, languagesFor(rules, CODING_LANGUAGES).filter((l) => (rules.style === "sql" || l !== "sql") && l !== "other"));
  const canCompute = !!answerCode(answerMd, runnable);
  const [count, setCount] = useState<string>("10");
  const [chosenOutputs, setOutputs] = useState<Outputs | null>(null);
  const outputs = chosenOutputs ?? (canCompute ? "compute" : "ai");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ cases: Drafted[]; model: string } | null>(null);
  const [page, setPage] = useState(1);

  const kept = mode === "replace" ? [] : existing.hidden;
  const room = CODING_LIMITS.cases - existing.samples.length - kept.length;
  const wanted = Math.min(Number(count), room);
  const incoming: CodingCase[] = (result?.cases ?? []).map(({ stdin, expected }) => ({ stdin, expected }));
  const after = [...existing.samples, ...kept, ...incoming];
  const blocked =
    after.length > CODING_LIMITS.cases
      ? `添加后共 ${after.length} 个用例，超过 ${CODING_LIMITS.cases} 个的上限。`
      : casesBytes(after) > CODING_LIMITS.totalBytes
        ? `添加后测试数据共 ${formatBytes(casesBytes(after))}，超过 ${formatBytes(CODING_LIMITS.totalBytes)} 的上限。`
        : null;

  const generate = async () => {
    setBusy(true);
    setError(null);
    const res = await callAction(() =>
      aiCodingCasesAction({
        title,
        prompt,
        samples: existing.samples.slice(0, 3),
        reference,
        rules: { style: rules.style, signature: rules.signature, sqlDialect: rules.style === "sql" ? rules.sqlDialect : undefined },
        count: wanted,
        withOutputs: outputs === "ai",
        notes,
      }),
    );
    setBusy(false);
    if (!res.ok) return setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
    setResult({ cases: res.data.cases.slice(0, wanted), model: res.data.model });
    setPage(1);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title="AI 生成测试用例"
      description="根据题干、公开样例和参考解答中的代码编写隐藏用例；隐藏用例不会发送给 AI。每次生成计入 AI 使用次数。"
      size="lg"
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={() => setResult(null)}>
              重新生成
            </Button>
            <Button variant="primary" disabled={!incoming.length || !!blocked} onClick={() => onApply(incoming, mode, outputs === "compute")}>
              {outputs === "compute" ? `添加 ${incoming.length} 个用例并生成输出` : `添加 ${incoming.length} 个用例`}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button variant="primary" loading={busy} disabled={!ai || wanted < 1 || !prompt.trim()} onClick={() => void generate()}>
              {!busy && <Sparkles className="size-4" aria-hidden="true" />}
              生成 {Math.max(wanted, 0)} 个用例
            </Button>
          </>
        )
      }
    >
      {ai === false ? (
        <Alert tone="info" title="还没有可用的 AI 模型">
          在 <Link href="/manage/ai/models" className="text-pine underline">AI 助手 → 模型设置</Link> 中配置自己的模型，或申请使用管理员的共享模型。
        </Alert>
      ) : !result ? (
        <div className="space-y-4">
          {!prompt.trim() && (
            <Alert tone="warning" title="请先填写题干">
              AI 根据题干中的输入格式和数据范围编写用例。
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="生成数量" hint={wanted < Number(count) ? (room > 0 ? `最多还能添加 ${room} 个用例，将生成 ${room} 个。` : "用例已达上限，可以选择替换已有的隐藏用例。") : undefined}>
              <Segmented aria-label="生成数量" size="sm" value={count} onChange={setCount} options={AI_CASE_COUNTS.map((n) => ({ value: String(n), label: `${n} 个` }))} />
            </Field>
            <Field label="已有的隐藏用例">
              <Segmented
                aria-label="已有的隐藏用例"
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "append", label: `保留（${existing.hidden.length}）` },
                  { value: "replace", label: "替换" },
                ]}
              />
            </Field>
          </div>
          <Field
            label="期望输出"
            hint={
              outputs === "compute"
                ? canCompute
                  ? "AI 只编写输入；添加后用参考解答运行得到输出，最可靠。"
                  : "参考答案里没有可运行的代码：添加后需要在「用代码生成输出」中写下参考解答。"
                : "AI 推算的输出可能有误，保存前请核对。"
            }
          >
            <Segmented
              aria-label="期望输出"
              size="sm"
              value={outputs}
              onChange={setOutputs}
              options={[
                { value: "compute", label: "运行参考解答得到" },
                { value: "ai", label: "由 AI 给出" },
              ]}
            />
          </Field>
          <Field label="补充要求（可选）" htmlFor="ai-case-notes" hint="例如：包含 n = 1 和 n 取最大值的情况；数组元素可能为负数。">
            <Textarea id="ai-case-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <p className="text-meta text-ink-3">
            发送给 AI：题干{existing.samples.length > 0 && `、${Math.min(existing.samples.length, 3)} 个公开样例`}
            {reference && `、参考答案中的 ${LANGUAGE_LABEL[reference.language]} 代码`}。
          </p>
          {error && (
            <Alert tone="error" title="生成失败">
              {error}
            </Alert>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-2" role="status">
            AI 生成了 <span className="tabular font-semibold text-ink">{incoming.length}</span> 个隐藏用例
            {outputs === "compute" ? "，添加后运行参考解答生成期望输出" : "，期望输出由 AI 推算，请核对"}。
          </p>
          {blocked && (
            <Alert tone="error" title="超过上限">
              {blocked}
            </Alert>
          )}
          <div className="overflow-hidden rounded-2xl border border-line">
            <table className="w-full table-fixed text-sm" aria-label="生成预览">
              <thead className="bg-surface-2 text-left text-xs text-ink-3">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2 font-medium">#</th>
                  <th scope="col" className="w-1/3 px-2 py-2 font-medium">说明</th>
                  <th scope="col" className="px-2 py-2 font-medium">输入</th>
                  <th scope="col" className="px-2 py-2 font-medium">期望输出</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.cases.slice((page - 1) * PREVIEW, page * PREVIEW).map((c, i) => (
                  <tr key={(page - 1) * PREVIEW + i} className="align-top">
                    <td className="tabular px-3 py-2 font-medium">{(page - 1) * PREVIEW + i + 1}</td>
                    <td className="px-2 py-2 text-meta text-ink-2">{c.note || <span className="text-ink-3">—</span>}</td>
                    <td className="truncate px-2 py-2 font-mono text-meta" title={c.stdin}>
                      {firstLine(c.stdin)}
                    </td>
                    <td className="truncate px-2 py-2 font-mono text-meta" title={c.expected}>
                      {c.expected ? firstLine(c.expected) : <Badge tone="warning">待生成</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={incoming.length} pageSize={PREVIEW} pageSizeOptions={[]} unit="个" onChange={setPage} />
          <p className="text-xs text-ink-3">模型：{result.model}</p>
        </div>
      )}
    </Dialog>
  );
}
