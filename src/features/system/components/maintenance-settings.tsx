"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { saveMaintenanceAction } from "../actions";

/** 维护模式: opens or closes the site for writing, with a sentence shown to everybody meanwhile. */
export function MaintenanceSettings({ on, message: initial, since }: { on: boolean; message: string; /** Ready to show. */ since: string | null }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [message, setMessage] = useState(initial);
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (next: boolean, done: (exams: number) => string) => {
    setError(null);
    start(async () => {
      const res = await callAction(() => saveMaintenanceAction({ on: next, message }));
      if (!res.ok) return setError(res.message);
      // A toast: this card is mounted anew once the page shows the other state.
      toast({ title: done(res.data.exams), tone: "success", duration: 8000 });
      router.refresh();
    });
  };
  const turnOn = async () => {
    const yes = await confirm({
      title: "开启维护模式？",
      description: "其他用户会立刻变成只能浏览：不能保存、练习、交卷或注册。正在进行的考试会暂停计时，关闭后补回时间。",
      confirmText: "开启",
    });
    if (yes) save(true, () => "已开启维护模式，打开着的页面会马上看到提示。");
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (on) save(true, () => "说明已更新。");
        else void turnOn();
      }}
    >
      {on && (
        <Alert tone="warning" title="维护模式已开启">
          {since && `从 ${since} 开始。`}其他用户现在只能浏览，提醒和周报也暂停发送。
        </Alert>
      )}
      <Field label="给用户的说明（可选）" htmlFor="maintenance-message" hint="显示在每个页面顶部和登录页，例如「正在升级数据库，预计 22:30 恢复」。">
        <Textarea id="maintenance-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} rows={2} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        {on ? (
          <>
            <Button type="submit" variant="secondary" disabled={pending || message.trim() === initial}>
              更新说明
            </Button>
            <Button variant="primary" loading={pending} onClick={() => save(false, (exams) => (exams ? `已关闭维护模式，${exams} 场进行中的考试补回了暂停的时间。` : "已关闭维护模式，所有人都可以照常使用了。"))}>
              关闭维护模式
            </Button>
          </>
        ) : (
          <Button type="submit" variant="primary" loading={pending}>
            开启维护模式
          </Button>
        )}
      </div>
    </form>
  );
}
