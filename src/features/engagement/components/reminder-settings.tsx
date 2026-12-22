"use client";

import { BellRing } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Field, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { subscribeDevice, type PushFailure } from "../push-device";
import { reminderSettingsAction, subscribePushAction, testPushAction, unsubscribePushAction, weeklyNoticesAction, winbackSettingsAction } from "../actions";

const TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

type DeviceState = "unsupported" | "denied" | "off" | "on";

/** Daily reminder time and this device's notification subscription. */
export function ReminderSettings({
  enabled: initialEnabled,
  time: initialTime,
  winback: initialWinback = true,
  groupDigest: initialDigest = true,
  challengeReminder: initialChallenge = true,
  devices,
  publicKey,
}: {
  enabled: boolean;
  time: string;
  winback?: boolean;
  groupDigest?: boolean;
  challengeReminder?: boolean;
  devices: number;
  /** The server's VAPID key, ready before the click so the permission request needs no await first. */
  publicKey: string | null;
}) {
  const [groupDigest, setGroupDigest] = useState(initialDigest);
  const [challengeReminder, setChallengeReminder] = useState(initialChallenge);
  const weekly = (key: "groupDigest" | "challengeReminder", v: boolean, set: (v: boolean) => void, on: string, off: string) => {
    set(v);
    start(async () => {
      const res = await callAction(() => weeklyNoticesAction({ [key]: v }));
      if (res.ok) toast({ tone: "success", title: v ? on : off });
      else {
        set(!v);
        toast({ tone: "error", title: res.message });
      }
    });
  };
  const toast = useToast();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [winback, setWinbackOn] = useState(initialWinback);
  const [time, setTime] = useState(initialTime);
  const [device, setDevice] = useState<DeviceState>("off");
  // Why the last attempt stopped; stays next to the button until the next try.
  const [problem, setProblem] = useState<Pick<PushFailure, "title" | "hint"> | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setDevice("unsupported");
      if (Notification.permission === "denied") return setDevice("denied");
      // No subscription on the server means none on this device either; skip asking the browser
      // (some engines block the page while looking up a push subscription).
      if (!devices) return;
      const reg = await navigator.serviceWorker.getRegistration();
      setDevice((await reg?.pushManager.getSubscription()) ? "on" : "off");
    }, 0);
    return () => clearTimeout(t);
  }, [devices]);

  const save = (next: { enabled: boolean; time: string }) =>
    start(async () => {
      const res = await callAction(() => reminderSettingsAction(next));
      if (res.ok) toast({ tone: "success", title: next.enabled ? `每天 ${next.time} 提醒你复习` : "已关闭每日提醒" });
      else toast({ tone: "error", title: res.message });
    });

  const enableDevice = () => {
    setProblem(null);
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setDevice("unsupported");
    // Started synchronously: the permission prompt has to go out inside the click.
    const attempt = subscribeDevice({ production: process.env.NODE_ENV === "production", publicKey, notification: Notification, serviceWorker: navigator.serviceWorker });
    start(async () => {
      const result = await attempt;
      if (!result.ok) {
        setDevice(result.reason === "denied" ? "denied" : "off");
        setProblem(result);
        toast({ tone: "error", title: result.title });
        return;
      }
      const res = await callAction(() => subscribePushAction({ endpoint: result.endpoint, userAgent: navigator.userAgent.slice(0, 300) }));
      if (res.ok) {
        setDevice("on");
        toast({ tone: "success", title: "这台设备会收到提醒" });
      } else {
        setProblem({ title: res.message, hint: "这台设备的订阅没有保存到服务器，可以再点一次重试。" });
        toast({ tone: "error", title: res.message });
      }
    });
  };

  const disableDevice = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await callAction(() => unsubscribePushAction(sub.endpoint));
        await sub.unsubscribe();
      }
      setDevice("off");
    });

  return (
    <section className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex items-start gap-3">
        <span className="zl-pebble flex size-10 shrink-0 items-center justify-center rounded-xl">
          <BellRing className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-semibold">每日提醒</h2>
          <p className="mt-0.5 text-sm text-ink-3">在你选的时间，如果有到期的题或今日目标未完成，会给开启了通知的设备发一条提醒。有到期题时直接在通知里出「今天这一题」，点「想起来了 / 没想起来」就记下自评，不用打开应用。</p>
        </div>
      </div>
      <Switch
        checked={enabled}
        onChange={(v) => {
          setEnabled(v);
          save({ enabled: v, time });
        }}
        label="开启每日提醒"
        description={devices ? `已有 ${devices} 台设备开启通知` : "还没有设备开启通知"}
      />
      <Switch
        checked={winback}
        onChange={(v) => {
          setWinbackOn(v);
          start(async () => {
            const res = await callAction(() => winbackSettingsAction(v));
            if (res.ok) toast({ tone: "success", title: v ? "离开几天后会提醒你回来" : "已关闭久未学习提醒" });
            else {
              setWinbackOn(!v);
              toast({ tone: "error", title: res.message });
            }
          });
        }}
        label="久未学习时提醒我"
        description="离开 3、7、14 天时各提醒一次（推送到开启通知的设备，没有设备时发邮件），之后不再打扰，直到你下次回来学习。已开启每日提醒的设备不会重复收到。"
      />
      <Switch
        checked={groupDigest}
        onChange={(v) => weekly("groupDigest", v, setGroupDigest, "每周一会收到小组周报", "已关闭小组周报")}
        label="小组周报"
        description="每周一在提醒时间，告诉你每个学习小组上周的合作目标和一起连续的天数（站内通知）。"
      />
      <Switch
        checked={challengeReminder}
        onChange={(v) => weekly("challengeReminder", v, setChallengeReminder, "每周挑战更新和截止时会提醒你", "已关闭每周挑战提醒")}
        label="每周挑战提醒"
        description="上周做过挑战的，周一出新题时提醒一次；最近一个月参加过的，周日截止前提醒一次。已开启每日提醒的设备只在站内显示，不重复推送。"
      />
      {enabled && (
        <Field label="提醒时间" htmlFor="reminder-time" hint="按“设置”里的时区计算。">
          <Select
            id="reminder-time"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              save({ enabled, time: e.target.value });
            }}
            className="w-40"
          >
            {TIMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <span className="mr-auto text-sm text-ink-2">
          这台设备：
          {device === "on" ? "已开启通知" : device === "denied" ? "通知被浏览器阻止" : device === "unsupported" ? "浏览器不支持（iOS 需先添加到主屏幕）" : "未开启"}
        </span>
        {device === "off" && (
          <Button size="sm" variant="primary" loading={pending} onClick={enableDevice}>
            在此设备接收通知
          </Button>
        )}
        {device === "on" && (
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => testPushAction());
                  toast(
                    !res.ok
                      ? { tone: "error", title: res.message }
                      : res.data.sent < res.data.total
                        ? { tone: "error", title: `测试通知没有全部送出（${res.data.sent}/${res.data.total}）`, description: res.data.problem ?? undefined }
                        : { tone: "success", title: `已发送测试通知（${res.data.sent}/${res.data.total}）` },
                  );
                })
              }
            >
              发送测试通知
            </Button>
            <Button size="sm" variant="ghost" onClick={disableDevice}>
              关闭
            </Button>
          </>
        )}
      </div>
      {problem && device !== "on" && (
        <Alert tone="warning" title={problem.title}>
          {problem.hint}
        </Alert>
      )}
    </section>
  );
}
