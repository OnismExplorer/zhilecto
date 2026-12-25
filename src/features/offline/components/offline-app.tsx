"use client";

import { ArrowLeft, CloudOff, CloudUpload, Download, Play, Trash2, Wifi } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { MultiSelect } from "@/components/ui/multi-select";
import { Select } from "@/components/ui/field";
import { useOnline } from "@/components/shell/connectivity";
import { useServiceWorker } from "@/components/shell/pwa";
import { prepareMath } from "@/lib/math";
import { mdToPlain } from "@/lib/plain-text";
import { RATING_LABEL } from "@/lib/review/scheduler";
import {
  deletePack,
  dropQueued,
  lastUser,
  listPacks,
  listQueue,
  rememberUser,
  savePack,
  syncQueue,
  type QueuedRating,
  type StoredPack,
} from "@/lib/offline/store";
import type { OfflinePack } from "../service";
import { OfflineRunner } from "./offline-runner";

type Meta = { user: { id: string; displayName: string | null }; topics: { id: string; name: string; count: number }[] };

export function OfflineApp() {
  const confirm = useConfirm();
  useServiceWorker();
  const online = useOnline();
  const [user, setUser] = useState<{ id: string; displayName: string | null } | null>(null);
  const [ready, setReady] = useState(false);
  const [meta, setMeta] = useState<Meta | null | "signed-out">(null);
  const [packs, setPacks] = useState<StoredPack[]>([]);
  const [queue, setQueue] = useState<QueuedRating[]>([]);
  const [practising, setPractising] = useState<StoredPack | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [form, setForm] = useState({ scope: ["due"] as string[], topics: [] as string[], size: "50" });
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async (uid: string) => {
    const [p, q] = await Promise.all([listPacks(uid), listQueue(uid)]);
    setPacks(p.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt)));
    setQueue(q);
  }, []);

  // Who is this device's user? Offline: the last signed-in user; online: the session, if any.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const known = lastUser();
      if (known) {
        setUser(known);
        await reload(known.id);
      }
      if (navigator.onLine) {
        const res = await fetch("/api/offline/meta", { cache: "no-store" }).catch(() => null);
        if (cancelled) return;
        if (res?.ok) {
          const m = ((await res.json()) as { data: Meta }).data;
          setMeta(m);
          rememberUser(m.user);
          setUser(m.user);
          const r = await syncQueue(m.user.id);
          if (!cancelled && r?.applied) setMsg({ tone: "success", text: `已同步 ${r.applied} 条离线自评。` });
          await reload(m.user.id);
        } else if (res?.status === 401) setMeta("signed-out");
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const sync = useCallback(async () => {
    if (!user) return;
    const r = await syncQueue(user.id);
    await reload(user.id);
    if (r) setMsg({ tone: r.failed ? "info" : "success", text: `已同步 ${r.applied} 条自评${r.failed ? `，${r.failed} 条没有计入，见下方原因` : ""}。` });
  }, [user, reload]);

  // Upload queued ratings when the connection comes back.
  useEffect(() => {
    const onOnline = () => void sync();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sync]);

  async function download() {
    if (!user || meta === null || meta === "signed-out") return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/offline/pack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: form.scope, size: Number(form.size), topics: form.topics }),
    }).catch(() => null);
    setBusy(false);
    const json = (await res?.json().catch(() => null)) as { ok: boolean; data?: OfflinePack; message?: string } | null;
    if (!res?.ok || !json?.data) return setMsg({ tone: "error", text: json?.message ?? "下载失败，请检查网络后重试。" });
    if (!json.data.questions.length) return setMsg({ tone: "info", text: "符合条件的题目为 0 道，换个条件试试。" });
    // The service worker keeps what is loaded now: formulas are drawn without a connection too.
    if (json.data.questions.some((q) => prepareMath(`${q.prompt}\n${JSON.stringify(q)}`).math)) await import("@/components/markdown-math").catch(() => null);
    await savePack({ ...json.data, userId: user.id, downloadedAt: new Date().toISOString() });
    await reload(user.id);
    setMsg({ tone: "success", text: `已下载「${json.data.name}」，共 ${json.data.questions.length} 道，断网后也可以练习。` });
  }

  if (practising && user) {
    return (
      <OfflineRunner
        pack={practising}
        userId={user.id}
        onExit={async () => {
          setPractising(null);
          await reload(user.id);
          if (navigator.onLine) void sync();
        }}
      />
    );
  }

  const pending = queue.filter((q) => q.status === "pending");
  const failed = queue.filter((q) => q.status !== "pending");

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
          {online ? (
            <a href="/today" className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm text-ink-2 hover:bg-wash-2">
              <ArrowLeft className="size-4" aria-hidden="true" />
              今日
            </a>
          ) : (
            <span className="brand-mark inline-flex">
              <Image src="/brand/zhilecto-mark.png" alt="知拾" width={30} height={23} />
            </span>
          )}
          <div className="flex-1 text-sm font-medium">离线练习</div>
          <span className={`inline-flex items-center gap-1.5 text-xs ${online ? "text-pine" : "text-hard"}`}>
            {online ? <Wifi className="size-3.5" aria-hidden="true" /> : <CloudOff className="size-3.5" aria-hidden="true" />}
            {online ? "在线" : "离线"}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-title font-semibold tracking-tight">离线题包</h1>
          <p className="mt-2 text-body text-ink-3">
            联网时把题目下载到这台设备，没有网络也能练习；自评先保存在本机，联网后自动同步。退出登录会删除这些数据。
          </p>
        </div>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {ready && !user && (
          <Alert tone="info" title="这台设备还没有登录过" actions={online ? <a href="/login?next=/offline" className={buttonClass("primary", "sm")}>登录</a> : undefined}>
            请在联网时登录并下载题包。
          </Alert>
        )}
        {meta === "signed-out" && user && (
          <Alert tone="warning" title="登录已过期" actions={<a href="/login?next=/offline" className={buttonClass("secondary", "sm")}>重新登录</a>}>
            仍可练习已下载的题包；重新登录后才能同步自评和下载新题包。
          </Alert>
        )}

        {(pending.length > 0 || failed.length > 0) && (
          <section className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">待同步 {pending.length} 条</h2>
              <Button size="sm" variant="secondary" disabled={!online || !pending.length || meta === "signed-out"} onClick={sync}>
                <CloudUpload className="size-4" aria-hidden="true" />
                立即同步
              </Button>
            </div>
            {failed.length > 0 && (
              <ul className="mt-4 space-y-2">
                {failed.map((f) => (
                  <li key={f.requestId} className="flex items-start justify-between gap-3 rounded-xl bg-hard-soft/60 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{mdToPlain(f.prompt)}</span>
                      <span className="text-hard">
                        {RATING_LABEL[f.rating]}：{f.message}
                      </span>
                    </span>
                    <button type="button" className="shrink-0 text-xs text-ink-3 hover:text-ink" onClick={async () => (await dropQueued(f.requestId), user && reload(user.id))}>
                      知道了
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section>
          <h2 className="mb-3 font-semibold">已下载</h2>
          {packs.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">还没有下载题包。</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {packs.map((p) => {
                const done = Object.keys(p.done ?? {}).length;
                return (
                  <li key={p.packId} className="flex flex-wrap items-center gap-3 px-4 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="mt-0.5 text-xs text-ink-3 tabular">
                        {p.questions.length} 道 · 已练 {done} · 下载于 {new Date(p.downloadedAt).toLocaleString("zh-CN")}
                      </div>
                    </div>
                    <Button size="sm" variant="primary" onClick={() => setPractising(p)}>
                      <Play className="size-3.5 fill-current" aria-hidden="true" />
                      {done && done < p.questions.length ? "继续" : "练习"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger-ghost"
                      aria-label={`删除 ${p.name}`}
                      onClick={async () => {
                        if (!(await confirm({ title: "删除这个题包？", description: "未同步的自评会保留。", confirmText: "删除", tone: "danger" }))) return;
                        await deletePack(p.packId);
                        if (user) await reload(user.id);
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {online && meta && meta !== "signed-out" && (
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-semibold">下载新题包</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <MultiSelect
                aria-label="范围"
                unit="种范围"
                placeholder="全部题目"
                values={form.scope}
                onChange={(scope) => setForm({ ...form, scope })}
                options={[
                  { value: "due", label: "到期与新题" },
                  { value: "starred", label: "收藏" },
                ]}
              />
              <MultiSelect
                aria-label="专题"
                unit="个专题"
                placeholder="全部专题"
                values={form.topics}
                onChange={(topics) => setForm({ ...form, topics })}
                options={meta.topics.map((t) => ({ value: t.id, label: t.name, hint: t.count }))}
              />
              <Select aria-label="题量" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })}>
                {["20", "50", "100", "200"].map((n) => (
                  <option key={n} value={n}>
                    最多 {n} 道
                  </option>
                ))}
              </Select>
            </div>
            <Button className="mt-4" variant="secondary" loading={busy} onClick={download}>
              <Download className="size-4" aria-hidden="true" />
              下载到这台设备
            </Button>
            <p className="mt-3 text-xs text-ink-3">
              <Badge tone="outline">提示</Badge> 离线练习的新题不计入每日新题上限；若同一道题在其他设备上先被自评，离线自评会提示冲突而不会覆盖。
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
