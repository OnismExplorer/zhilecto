"use client";

import { useFirstFocus } from "@/lib/use-first-focus";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { LinkPicker } from "@/components/forms/link-picker";
import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { SaveStatus } from "@/components/forms/save-status";
import { TagInput } from "@/components/forms/tag-input";
import { useDraftForm } from "@/components/forms/use-draft-form";
import { useUser } from "@/components/shell/user-context";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { draftKey } from "@/lib/drafts";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty } from "@/lib/validation/schemas";
import { searchKnowledgeAction } from "@/features/knowledge/actions";
import { createQuestionAction, updateQuestionAction } from "../actions";
import type { EditableQuestion } from "../service";
import { EMPTY_QUESTION, questionToFormValues, typeFieldsToPayload, type QuestionFormValues } from "../form-values";
import { TypeEditor } from "./type-editor";


function toPayload(v: QuestionFormValues) {
  const { knowledge, options: _o, correct: _c, judge: _j, blanks: _b, blankOrdered: _bo, blankCaseSensitive: _bc, optionsFixed: _of, codingLanguage: _cl, codingStarter: _cs, codingMode: _cm, codingTimeLimitMs: _ct, codingMemoryLimitMb: _cml, codingComparison: _cc, codingSamples: _csa, ...rest } = {
    ...EMPTY_QUESTION,
    ...v,
  };
  return { ...rest, ...typeFieldsToPayload({ ...EMPTY_QUESTION, ...v }), knowledgeIds: knowledge.map((k) => k.id) };
}

type Conflict = { server: EditableQuestion };

export function QuestionForm({
  mode,
  questionId,
  version: initialVersion,
  initial,
  topics,
  tags,
}: {
  mode: "create" | "edit";
  questionId?: string;
  version?: number;
  initial: QuestionFormValues;
  topics: string[];
  tags: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useUser();
  const [version, setVersion] = useState(initialVersion ?? 0);
  const form = useDraftForm(draftKey(user.id, mode === "create" ? "question:new" : `question:${questionId}`), initial, version);
  const { values, set } = form;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ message: string; auth?: boolean } | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [saving, setSaving] = useState(false);
  const first = useFirstFocus<HTMLInputElement>(mode === "create");
  const [more, setMore] = useState(
    !!(initial.pitfallsMd || initial.personalAnswerMd || initial.sourceUrl || initial.sourceNote || initial.externalId),
  );

  const searchKnowledge = useCallback(async (q: string) => {
    const res = await searchKnowledgeAction(q);
    return res.ok
      ? { ok: true as const, data: res.data.map((k) => ({ id: k.id, label: k.title, meta: k.topicName })) }
      : res;
  }, []);

  async function submit(overrideVersion?: number) {
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.setStatus({ kind: "saving" });
    const payload = toPayload(values);
    const res = await callAction<{ id?: string; version?: number; answerChanged?: boolean }>(() =>
      mode === "create"
        ? createQuestionAction(payload)
        : updateQuestionAction(questionId!, overrideVersion ?? version, payload),
    );
    setSaving(false);
    if (res.ok) {
      form.markSaved();
      setConflict(null);
      if (mode === "create") {
        router.push(`/questions/${res.data.id}?created=1`);
      } else {
        setVersion(res.data.version ?? version);
        router.push(`/questions/${questionId}${res.data.answerChanged ? "?answerChanged=1" : "?saved=1"}`);
      }
      return;
    }
    form.setStatus({ kind: "error", message: res.code === "VALIDATION" ? "请修正标记的字段" : res.message });
    if (res.fieldErrors) setErrors(res.fieldErrors);
    if (res.code === "CONFLICT" && res.server) {
      setConflict({ server: res.server as EditableQuestion });
    } else if (res.code === "UNAUTHENTICATED") {
      setFormError({ message: res.message, auth: true });
    } else if (res.code !== "VALIDATION") {
      setFormError({ message: res.message });
    }
  }

  const err = (k: string) => errors[k];
  const type = values.type ?? "essay";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-6"
      noValidate
    >
      {form.pendingDraft && (
        <Alert
          tone="info"
          title="发现这台设备上未提交的草稿"
          actions={
            <>
              <Button size="sm" variant="soft" onClick={form.restoreDraft}>
                恢复草稿
              </Button>
              <Button size="sm" variant="danger-ghost" onClick={form.discardDraft}>
                丢弃
              </Button>
            </>
          }
        >
          保存于 {new Date(form.pendingDraft.savedAt).toLocaleString("zh-CN")}
          {mode === "edit" && form.pendingDraft.baseVersion !== undefined && form.pendingDraft.baseVersion !== version &&
            "。注意：草稿之后服务器上的题目已有更新，恢复后保存可能提示冲突。"}
        </Alert>
      )}

      {conflict && (
        <Alert
          tone="warning"
          title="保存冲突：这道题已在其他地方被修改"
          actions={
            <>
              <Button size="sm" variant="danger" onClick={() => submit(conflict.server.version)} loading={saving}>
                用我的版本覆盖
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const serverValues = questionToFormValues(conflict.server);
                  form.replaceValues(serverValues);
                  form.discardDraft();
                  setVersion(conflict.server.version);
                  setConflict(null);
                  form.setStatus({ kind: "clean" });
                }}
              >
                放弃我的修改，载入服务器版本
              </Button>
            </>
          }
        >
          <p>你的修改没有覆盖服务器内容，仍保存在本机草稿中。服务器版本更新于 {new Date(conflict.server.updatedAt).toLocaleString("zh-CN")}：</p>
          <div className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface/70 p-3 text-meta whitespace-pre-wrap text-ink-2">
            <strong>题干：</strong>
            {conflict.server.prompt}
            {"\n\n"}
            <strong>答案：</strong>
            {conflict.server.answerMd.slice(0, 800)}
          </div>
        </Alert>
      )}

      {formError && (
        <Alert
          tone="error"
          actions={
            formError.auth ? (
              <Link href={`/login?expired=1&next=${encodeURIComponent(pathname)}`} className={buttonClass("secondary", "sm")}>
                重新登录
              </Link>
            ) : null
          }
        >
          {formError.message}
        </Alert>
      )}

      <Field label="标题（可选）" htmlFor="title" hint="给题目起个短名，方便查找；留空时题库显示题干摘要。" error={err("title")}>
        <Input id="title" value={values.title ?? ""} onChange={(e) => set("title", e.target.value)} maxLength={LIMITS.titleMax} placeholder="例如：两数之和" ref={first} />
      </Field>
      <Field label="题干" htmlFor="prompt" required error={err("prompt")} aside={<Counter n={values.prompt.length} max={LIMITS.promptMax} />}>
        <MarkdownEditor
          id="prompt"
          maxLength={LIMITS.promptMax}
          value={values.prompt}
          onChange={(v) => set("prompt", v)}
          placeholder="例如：强缓存与协商缓存有什么区别？"
          rows={6}
          split
          invalid={!!err("prompt")}
        />
      </Field>

      <TypeEditor values={values} onChange={(next) => form.patch(next)} errors={errors} />

      <Field label="核心要点" htmlFor="keyPointsMd" required={type === "design"} hint={type === "design" ? "评分依据：每行一条，如「读写分离：缓存扛住热点读」。自评和 AI 点评都按这些要点逐条对照。" : "展开答案后先看到的快速检查清单，建议 3–5 条。"} error={err("keyPointsMd")}>
        <MarkdownEditor
          id="keyPointsMd"
          value={values.keyPointsMd}
          onChange={(v) => set("keyPointsMd", v)}
          placeholder={"- 是否向服务器验证\n- Cache-Control / ETag"}
          rows={4}
          invalid={!!err("keyPointsMd")}
        />
      </Field>

      <Field
        label={type === "essay" ? "完整答案" : type === "coding" ? "参考实现与解析" : "解析"}
        htmlFor="answerMd"
        required={type === "essay"}
        hint={type === "essay" ? undefined : type === "coding" ? "可选：参考代码与思路。" : "可选：留空会根据正确答案自动生成。"}
        error={err("answerMd")}
      >
        <MarkdownEditor
          id="answerMd"
          value={values.answerMd}
          onChange={(v) => set("answerMd", v)}
          placeholder="支持 Markdown、列表、表格与代码块"
          rows={10}
          invalid={!!err("answerMd")}
          split
        />
      </Field>

      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="专题" htmlFor="topic" hint="留空为“未分类”；输入新名称会在保存时自动创建，之后可在「管理 → 专题」设置颜色和说明。" error={err("topic")}>
          <Input id="topic" list="topic-list" value={values.topic} onChange={(e) => set("topic", e.target.value)} placeholder="例如：计算机网络" />
          <datalist id="topic-list">
            {topics.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
        <Field label="难度" htmlFor="difficulty" error={err("difficulty")}>
          <Select id="difficulty" value={values.difficulty} onChange={(e) => set("difficulty", e.target.value as Difficulty)}>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABEL[d]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="标签" htmlFor="tags" hint={`最多 ${LIMITS.tagsPerItem} 个，单个不超过 ${LIMITS.tagNameMax} 字符；新标签保存时自动创建，可在「管理 → 标签」设置颜色和说明。`} error={err("tags") ?? Object.entries(errors).find(([k]) => k.startsWith("tags."))?.[1]}>
        <TagInput id="tags" value={values.tags} onChange={(t) => set("tags", t)} suggestions={tags} invalid={!!err("tags")} />
      </Field>

      <Field label="关联知识点" htmlFor="knowledge-search" error={err("knowledgeIds")}>
        <LinkPicker
          id="knowledge-search"
          value={values.knowledge}
          onChange={(v) => set("knowledge", v)}
          search={searchKnowledge}
          placeholder="搜索知识点标题…"
          emptyHint="没有匹配的知识点，可以先在知识库中创建。"
        />
      </Field>

      <div className="rounded-2xl border border-line bg-surface-2/60">
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          className="flex h-12 w-full items-center justify-between px-4 text-sm font-medium text-ink-2"
          aria-expanded={more}
        >
          易错提醒、我的回答与来源
          <ChevronDown className={`size-4 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {more && (
          <div className="flex flex-col gap-6 border-t border-line p-4">
            <Field label="易错提醒" htmlFor="pitfallsMd" error={err("pitfallsMd")}>
              <MarkdownEditor id="pitfallsMd" value={values.pitfallsMd} onChange={(v) => set("pitfallsMd", v)} rows={3} placeholder="- 容易混淆的点" />
            </Field>
            <Field label="我的回答" htmlFor="personalAnswerMd" hint="与参考答案分开保存，适合记录自己的表达方式。" error={err("personalAnswerMd")}>
              <MarkdownEditor id="personalAnswerMd" value={values.personalAnswerMd} onChange={(v) => set("personalAnswerMd", v)} rows={4} />
            </Field>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field label="来源链接" htmlFor="sourceUrl" error={err("sourceUrl")}>
                <Input id="sourceUrl" type="url" inputMode="url" value={values.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://" aria-invalid={!!err("sourceUrl") || undefined} />
              </Field>
              <Field label="来源备注" htmlFor="sourceNote" error={err("sourceNote")}>
                <Input id="sourceNote" value={values.sourceNote} onChange={(e) => set("sourceNote", e.target.value)} placeholder="例如：某公司二面" />
              </Field>
            </div>
            <Field label="外部标识 external_id" htmlFor="externalId" hint="可选。用于 CSV 重复导入时匹配同一道题，账号内唯一。" error={err("externalId")}>
              <Input id="externalId" value={values.externalId} onChange={(e) => set("externalId", e.target.value)} className="font-mono text-sm" />
            </Field>
          </div>
        )}
      </div>

      <div data-action-bar="" className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-line bg-paper/95 px-4 pt-3 pb-9 backdrop-blur md:pb-3 sm:mx-0 sm:rounded-2xl sm:border sm:bg-surface/95 sm:px-5 md:bottom-4">
        <SaveStatus status={form.status} />
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={() => router.back()}>
            取消
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {mode === "create" ? "保存题目" : "保存修改"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Counter({ n, max }: { n: number; max: number }) {
  if (n < max * 0.8) return null;
  return <span className={`tabular text-xs ${n > max ? "text-again" : "text-ink-3"}`}>{n.toLocaleString()} / {max.toLocaleString()}</span>;
}
