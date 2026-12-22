"use client";

import { Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioCards, Switch } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { DateTimeField } from "@/components/ui/date-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { deleteAnnouncementAction, saveAnnouncementAction, setAnnouncementLiveAction } from "@/features/admin/actions";
import { AnnouncementCard } from "./announcement-banner";
import type { AnnouncementTone } from "../service";

export type EditableAnnouncement = { id: string; title: string; body: string; tone: AnnouncementTone; dismissible: boolean; startsAt: string; endsAt: string | null };

/** The date-time field speaks the browser's local time without a zone ("YYYY-MM-DDTHH:mm"). */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function AnnouncementEditor({ initial }: { initial?: EditableAnnouncement }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [tone, setTone] = useState<AnnouncementTone>(initial?.tone ?? "info");
  const [dismissible, setDismissible] = useState(initial?.dismissible ?? true);
  const [startsAt, setStartsAt] = useState(toLocalInput(initial?.startsAt ?? null));
  const [endsAt, setEndsAt] = useState(toLocalInput(initial?.endsAt ?? null));
  const [error, setError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {initial ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`编辑「${initial.title}」`}>
          <Pencil className="size-4" aria-hidden="true" />
          编辑
        </Button>
      ) : (
        <Button variant="primary" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          发布公告
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={initial ? "编辑公告" : "发布公告"}
        description={initial ? "保存后，之前关闭过这条公告的人会再次看到它。" : "公告显示在所有人「今日」页的顶部。"}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>取消</Button>
            <Button
              variant="primary"
              loading={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await callAction(() =>
                    saveAnnouncementAction(initial?.id ?? null, { title, body, tone, dismissible, startsAt: fromLocalInput(startsAt), endsAt: fromLocalInput(endsAt) }),
                  );
                  if (!res.ok) return setError({ message: res.message, fields: res.fieldErrors as Record<string, string> | undefined });
                  toast({ title: initial ? "公告已更新" : "公告已发布", tone: "success" });
                  setOpen(false);
                  if (!initial) {
                    setTitle("");
                    setBody("");
                    setDismissible(true);
                    setStartsAt("");
                    setEndsAt("");
                  }
                  router.refresh();
                })
              }
            >
              {initial ? "保存" : "发布"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && !error.fields && <Alert tone="error">{error.message}</Alert>}
          <Field label="标题" htmlFor="ann-title" required error={error?.fields?.title}>
            <Input id="ann-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} showCount />
          </Field>
          <Field label="正文" htmlFor="ann-body" hint="可选" error={error?.fields?.body}>
            <Textarea id="ann-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} />
          </Field>
          <RadioCards
            aria-label="样式"
            value={tone}
            onChange={setTone}
            options={[
              { value: "info", label: "通知", description: "一般消息" },
              { value: "success", label: "好消息", description: "新功能、活动" },
              { value: "warning", label: "提醒", description: "维护、变更" },
            ]}
          />
          <Switch
            id="ann-dismissible"
            checked={dismissible}
            onChange={setDismissible}
            label="允许关闭"
            description={dismissible ? "每个人可以关闭它，关闭后在自己的所有设备上都不再显示。" : "不显示关闭按钮，一直显示到结束时间。适合维护通知等必须看到的消息。"}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="开始时间" htmlFor="ann-start" hint="留空表示立即">
              <DateTimeField id="ann-start" value={startsAt} onChange={setStartsAt} placeholder="立即，或输入“明天 9 点”" />
            </Field>
            <Field label="结束时间" htmlFor="ann-end" hint="留空表示一直显示" error={error?.fields?.endsAt}>
              <DateTimeField id="ann-end" value={endsAt} onChange={setEndsAt} placeholder="一直显示，或输入“下周五 18 点”" defaultTime={{ h: 23, m: 55 }} />
            </Field>
          </div>
          {/* What everyone will see at the top of 今日, as it will look. */}
          <section aria-label="首页显示效果" className="rounded-2xl border border-dashed border-line-strong bg-paper p-3">
            <h3 className="mb-2 text-xs font-medium text-ink-3">
              首页显示效果{startsAt ? ` · ${new Date(startsAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 起显示` : " · 发布后立即显示"}
            </h3>
            <AnnouncementCard a={{ title, body, tone, dismissible }} preview />
          </section>
        </div>
      </Dialog>
    </>
  );
}

export function DeleteAnnouncement({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger-ghost"
      loading={pending}
      aria-label={`删除「${title}」`}
      onClick={async () => {
        if (!(await confirm({ title: `删除公告「${title}」？`, confirmText: "删除", tone: "danger" }))) return;
        start(async () => {
          const res = await callAction(() => deleteAnnouncementAction(id));
          if (!res.ok) return void toast({ title: "删除失败", description: res.message, tone: "error" });
          router.refresh();
        });
      }}
    >
      <Trash2 className="size-4" aria-hidden="true" />
    </Button>
  );
}

/** 下线 (ends it now, keeps it) / 重新上线 (shows it again, no end): reversible, unlike 删除. */
export function AnnouncementLive({ id, title, live }: { id: string; title: string; live: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      loading={pending}
      aria-label={`${live ? "下线" : "重新上线"}「${title}」`}
      onClick={() =>
        start(async () => {
          const res = await callAction(() => setAnnouncementLiveAction(id, !live));
          if (!res.ok) return void toast({ title: live ? "下线失败" : "上线失败", description: res.message, tone: "error" });
          toast({ title: live ? `「${title}」已下线，可随时重新上线` : `「${title}」已重新上线`, tone: "success" });
          router.refresh();
        })
      }
    >
      {live ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      {live ? "下线" : "重新上线"}
    </Button>
  );
}
