"use client";

import { CalendarDays, Copy, RefreshCw } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { calendarOptionsAction, closeCalendarAction, openCalendarAction } from "../actions";
import { REFRESH_HOURS, type CalendarOptions } from "../feed";
import type { CalendarSettings as Settings } from "../service";

const TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});
const never = () => () => {};
/** Only reachable from here: an online calendar's servers cannot read it. */
const isPrivate = (host: string) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|lan|internal)$/.test(host);

/** 日历订阅: an address for the phone's or computer's calendar, and what it shows there. */
export function CalendarSettings({ initial, hasChallenge }: { initial: Settings; hasChallenge: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const [token, setToken] = useState(initial.token);
  const [options, setOptions] = useState<CalendarOptions>(initial.options);
  const [pending, start] = useTransition();
  const url = token && hydrated ? `${window.location.origin}/api/calendar/${token}.ics` : "";
  const webcal = url.replace(/^https?:/, "webcal:");

  const open = () =>
    start(async () => {
      const again = !!token;
      const res = await callAction(() => openCalendarAction());
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      setToken(res.data.token);
      toast({ tone: "success", title: again ? "已换成新地址" : "订阅地址已生成", description: again ? "旧地址不再更新，请在日历里重新添加。" : undefined });
    });
  const save = (next: Partial<CalendarOptions>) => {
    const before = options;
    const value = { ...options, ...next };
    setOptions(value);
    start(async () => {
      const res = await callAction(() => calendarOptionsAction(value));
      if (res.ok) return;
      setOptions(before);
      toast({ tone: "error", title: res.message });
    });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ tone: "success", title: "已复制订阅地址" });
    } catch {
      toast({ tone: "error", title: "没能复制，请长按或选中地址手动复制" });
    }
  };

  return (
    <section id="calendar" className="scroll-mt-24 space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6" aria-labelledby="calendar-heading">
      <div className="flex items-start gap-3">
        <span className="zl-pebble flex size-10 shrink-0 items-center justify-center rounded-xl">
          <CalendarDays className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="calendar-heading" className="font-semibold">日历订阅</h2>
          <p className="mt-0.5 text-sm text-ink-3">在手机或电脑自带的日历里，看到未来 30 天每天要复习多少、面试安排、计划的目标日和每周挑战的截止日，自动更新。</p>
        </div>
      </div>

      {!token ? (
        <Button variant="primary" onClick={open} loading={pending}>
          生成订阅地址
        </Button>
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <a href={webcal || undefined} className={buttonClass("primary")}>
                添加到 Apple 日历
              </a>
              <a href={url ? `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` : undefined} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
                Google 日历
              </a>
              <a href={url ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent("知拾")}` : undefined} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
                Outlook
              </a>
            </div>
            <Field label="订阅地址" htmlFor="calendar-url" hint="其他日历应用：找到「添加订阅日历」或「通过网址添加」，粘贴这个地址。">
              <div className="flex gap-2">
                <Input id="calendar-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 font-mono text-xs" />
                <Button variant="secondary" onClick={copy} aria-label="复制订阅地址">
                  <Copy className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </Field>
            {hydrated && isPrivate(window.location.hostname) && <Alert tone="info">这个网站只能在本机或局域网访问，Google 日历和网页版 Outlook 读不到它；同一网络里的 Apple 日历和桌面日历可以。</Alert>}
          </div>

          <div className="space-y-4 border-t border-line pt-5">
            <Switch checked={options.reviews} onChange={(reviews) => save({ reviews })} label="每天的复习量" description="例如「复习 23 题、5 张卡片」，不包含题目内容。" />
            {options.reviews && (
              <Field label="放在一天的什么时间" htmlFor="calendar-time">
                <Select id="calendar-time" value={options.time} onChange={(e) => save({ time: e.target.value })}>
                  <option value="">全天</option>
                  {TIMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Switch checked={options.plans} onChange={(plans) => save({ plans })} label="学习计划的目标日" description="计划的名称和目标岗位会显示在日历里。" />
            <Switch checked={options.interviews} onChange={(interviews) => save({ interviews })} label="面试安排" description="求职进度里定好时间的面试：公司、轮次、地点或会议链接。" />
            {hasChallenge && <Switch checked={options.challenge} onChange={(challenge) => save({ challenge })} label="每周挑战截止日" description="做完之后自动消失。" />}
            <Switch checked={options.alarm} onChange={(alarm) => save({ alarm })} label="让日历提醒我" description="复习在所选时间提醒（全天时不提醒），面试提前一小时，目标日和挑战在前一天晚上 8 点。Google 日历会忽略订阅日历里的提醒。" />
          </div>

          <div className="space-y-3 border-t border-line pt-5">
            <p className="text-xs leading-relaxed text-ink-3">
              日历应用自己决定多久更新一次：这里建议每 {REFRESH_HOURS} 小时，Google 日历可能要等一天。知道这个地址的人都能看到上面这些安排，请不要公开；不小心发出去了，就换一个。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={async () => {
                  if (await confirm({ title: "换一个订阅地址？", description: "旧地址马上失效，已经添加的日历需要用新地址重新添加。", confirmText: "换一个" })) open();
                }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                换一个地址
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirm({ title: "关闭日历订阅？", description: "地址马上失效，已经添加的日历不再更新，可以在日历应用里删除它。", confirmText: "关闭订阅", tone: "danger" }))) return;
                  start(async () => {
                    const res = await callAction(() => closeCalendarAction());
                    if (!res.ok) return void toast({ tone: "error", title: res.message });
                    setToken(null);
                    toast({ tone: "success", title: "已关闭日历订阅" });
                  });
                }}
              >
                关闭订阅
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
