"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { saveResumeAction } from "../actions";
import { RESUME_MAX } from "../shared";

export type ResumeText = { id?: string; name: string; content: string; notes?: string[] };

/** Looking over what was read from a file, or editing a résumé. Saving finds its projects. */
export function ResumeDialog({ resume, onClose, onSaved }: { resume: ResumeText; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState(resume.name);
  const [content, setContent] = useState(resume.content);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = !resume.id || content.trim() !== resume.content;

  const save = () =>
    start(async () => {
      setErrors({});
      setMessage(null);
      const res = await callAction(() => saveResumeAction(resume.id ?? null, { name, content }));
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return setMessage(res.message);
      }
      if (res.data.problem) toast({ tone: "error", title: "简历已保存，但没能识别项目", description: res.data.problem });
      else toast({ tone: "success", title: res.data.projects ? `已保存，找到 ${res.data.projects} 个项目` : "已保存" });
      onSaved(res.data.id);
    });

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!pending}
      size="lg"
      title={resume.id ? "编辑简历" : "添加简历"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button variant="primary" loading={pending} disabled={!name.trim() || !content.trim()} onClick={save}>
            {pending && changed ? "正在读懂简历，要十几秒…" : changed ? "保存并识别项目" : "保存"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="名称" htmlFor="resume-name" required error={errors.name}>
          <Input id="resume-name" value={name} maxLength={80} placeholder="例如：前端简历 2026" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="内容" htmlFor="resume-content" required error={errors.content} hint="检查一下项目经历是否完整，顺序乱了可以直接改。手机号、邮箱和证件号发给模型前会自动遮住。">
          <Textarea id="resume-content" rows={14} maxLength={RESUME_MAX} value={content} placeholder="把简历的文字粘贴到这里" onChange={(e) => setContent(e.target.value)} />
        </Field>
        {resume.notes?.map((n) => (
          <Alert key={n} tone="info">
            {n}。
          </Alert>
        ))}
        {message && <Alert tone="error">{message}</Alert>}
      </div>
    </Dialog>
  );
}
