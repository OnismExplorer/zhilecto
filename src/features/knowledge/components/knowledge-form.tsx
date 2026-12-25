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
import { Field, Input, Textarea } from "@/components/ui/field";
import { draftKey } from "@/lib/drafts";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import { searchQuestionsAction } from "@/features/questions/actions";
import { createKnowledgeAction, searchKnowledgeAction, updateKnowledgeAction } from "../actions";
import type { KnowledgeDetail } from "../service";
import { knowledgeToFormValues, type KnowledgeFormValues } from "../form-values";


export function KnowledgeForm({
  mode,
  knowledgeId,
  version: initialVersion,
  initial,
  topics,
  tags,
  draftScope,
  onCreated,
}: {
  mode: "create" | "edit";
  knowledgeId?: string;
  version?: number;
  initial: KnowledgeFormValues;
  topics: string[];
  tags: string[];
  /** Overrides the draft key (used by the Markdown import preview). */
  draftScope?: string;
  onCreated?: (id: string) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useUser();
  const [version, setVersion] = useState(initialVersion ?? 0);
  const form = useDraftForm(
    draftKey(user.id, draftScope ?? (mode === "create" ? "knowledge:new" : `knowledge:${knowledgeId}`)),
    initial,
    version,
  );
  const { values, set } = form;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ message: string; auth?: boolean } | null>(null);
  const [conflict, setConflict] = useState<KnowledgeDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const first = useFirstFocus<HTMLInputElement>(mode === "create" && !initial.title);
  const [more, setMore] = useState(!!(initial.sourceUrl || initial.sourceNote));

  const linkSearch = useCallback(async (q: string) => {
    const res = await searchKnowledgeAction(q);
    return res.ok ? res.data.filter((k) => k.id !== knowledgeId).map((k) => ({ id: k.id, title: k.title })) : [];
  }, [knowledgeId]);
  const searchQuestions = useCallback(async (q: string) => {
    const res = await searchQuestionsAction(q);
    return res.ok ? { ok: true as const, data: res.data.map((x) => ({ id: x.id, label: x.prompt, meta: x.topicName })) } : res;
  }, []);

  async function submit(overrideVersion?: number) {
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.setStatus({ kind: "saving" });
    const { questions, ...rest } = values;
    const payload = { ...rest, questionIds: questions.map((q) => q.id) };
    const res = await callAction<{ id?: string; version?: number }>(() =>
      mode === "create" ? createKnowledgeAction(payload) : updateKnowledgeAction(knowledgeId!, overrideVersion ?? version, payload),
    );
    setSaving(false);
    if (res.ok) {
      form.markSaved();
      setConflict(null);
      if (mode === "create") {
        if (onCreated) onCreated(res.data.id!);
        else router.push(`/knowledge/${res.data.id}?created=1`);
      } else {
        setVersion(res.data.version ?? version);
        router.push(`/knowledge/${knowledgeId}?saved=1`);
      }
      return;
    }
    form.setStatus({ kind: "error", message: res.code === "VALIDATION" ? "请修正标记的字段" : res.message });
    if (res.fieldErrors) setErrors(res.fieldErrors);
    if (res.code === "CONFLICT" && res.server) setConflict(res.server as KnowledgeDetail);
    else if (res.code === "UNAUTHENTICATED") setFormError({ message: res.message, auth: true });
    else if (res.code !== "VALIDATION") setFormError({ message: res.message });
  }

  const err = (k: string) => errors[k];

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
            "。注意：草稿之后服务器上的内容已有更新。"}
        </Alert>
      )}
      {conflict && (
        <Alert
          tone="warning"
          title="保存冲突：这条知识点已在其他地方被修改"
          actions={
            <>
              <Button size="sm" variant="danger" loading={saving} onClick={() => submit(conflict.version)}>
                用我的版本覆盖
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  form.replaceValues(knowledgeToFormValues(conflict));
                  form.discardDraft();
                  setVersion(conflict.version);
                  setConflict(null);
                  form.setStatus({ kind: "clean" });
                }}
              >
                放弃我的修改，载入服务器版本
              </Button>
            </>
          }
        >
          <p>你的修改仍保存在本机草稿中。服务器版本更新于 {new Date(conflict.updatedAt).toLocaleString("zh-CN")}：</p>
          <div className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface/70 p-3 text-meta whitespace-pre-wrap text-ink-2">
            <strong>{conflict.title}</strong>
            {"\n"}
            {conflict.bodyMd.slice(0, 800)}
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

      <Field label="标题" htmlFor="title" required error={err("title")}>
        <Input
          id="title"
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          maxLength={LIMITS.titleMax}
          placeholder="例如：浏览器缓存"
          className="text-base"
          aria-invalid={!!err("title") || undefined}
          ref={first}
        />
      </Field>
      <Field
        label="一句话总结"
        htmlFor="summary"
        hint="用一句话讲清它是什么，复习时最先看到。"
        error={err("summary")}
      >
        <Textarea
          id="summary"
          value={values.summary}
          onChange={(e) => set("summary", e.target.value)}
          maxLength={LIMITS.summaryMax}
          className="min-h-20"
          placeholder="浏览器缓存通过复用资源或验证资源是否变化，减少重复传输。"
        />
      </Field>
      <Field label="正文" htmlFor="bodyMd" required error={err("bodyMd")} hint="可自由组织：解释、例子、易错点。允许 https 图片链接。">
        <MarkdownEditor id="bodyMd" value={values.bodyMd} onChange={(v) => set("bodyMd", v)} rows={16} linkSearch={linkSearch} split invalid={!!err("bodyMd")} placeholder={"## 核心概念\n\n在这里写下自己的总结。"} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="专题" htmlFor="topic" hint="新名称在保存时自动创建。" error={err("topic")}>
          <Input id="topic" list="k-topic-list" value={values.topic} onChange={(e) => set("topic", e.target.value)} placeholder="留空为未分类" />
          <datalist id="k-topic-list">
            {topics.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
        <Field label="标签" htmlFor="k-tags" hint="新标签在保存时自动创建。" error={err("tags")}>
          <TagInput id="k-tags" value={values.tags} onChange={(t) => set("tags", t)} suggestions={tags} />
        </Field>
      </div>
      <Field label="关联题目" htmlFor="question-search" error={err("questionIds")}>
        <LinkPicker
          id="question-search"
          value={values.questions}
          onChange={(v) => set("questions", v)}
          search={searchQuestions}
          placeholder="搜索题干…"
          emptyHint="没有匹配的题目。"
        />
      </Field>
      <div className="rounded-2xl border border-line bg-surface-2/60">
        <button type="button" onClick={() => setMore((m) => !m)} className="flex h-12 w-full items-center justify-between px-4 text-sm font-medium text-ink-2" aria-expanded={more}>
          来源
          <ChevronDown className={`size-4 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {more && (
          <div className="grid gap-6 border-t border-line p-4 sm:grid-cols-2">
            <Field label="来源链接" htmlFor="k-sourceUrl" error={err("sourceUrl")}>
              <Input id="k-sourceUrl" type="url" value={values.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://" />
            </Field>
            <Field label="来源备注" htmlFor="k-sourceNote" error={err("sourceNote")}>
              <Input id="k-sourceNote" value={values.sourceNote} onChange={(e) => set("sourceNote", e.target.value)} />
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
            {mode === "create" ? "保存知识点" : "保存修改"}
          </Button>
        </div>
      </div>
    </form>
  );
}
