"use client";

import { BadgeCheck, Copy, Link2, RefreshCw } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Switch } from "@/components/ui/choice";
import { callAction } from "@/lib/result";
import {
  deleteBankAction,
  removeMemberAction,
  setBankLinkAction,
  setBankOfficialAction,
  setMemberRoleAction,
  subscribeAction,
  syncSubscriptionAction,
  unsubscribeAction,
} from "../actions";
import { CreateBankForm } from "./create-bank-form";

type Bank = {
  id: string;
  name: string;
  description: string;
  version: number;
  /** null: not a member yet (an official bank can be read before joining). */
  role: "owner" | "editor" | "viewer" | null;
  official: boolean;
  category: string;
  shareToken: string | null;
  inviteToken: string | null;
  members: { userId: string; name: string; role: "owner" | "editor" | "viewer"; joinedAt: string }[];
  subscribed: boolean;
  lastSyncedAt: string | null;
  updatesAvailable: number;
};

const ROLE = { owner: "创建者", editor: "编辑者", viewer: "只读" } as const;

/**
 * A link that can be turned on and off. The two links do very different things (read vs edit), so
 * each button says which link it makes or closes; the editing one asks before it is made.
 */
function LinkRow({
  label,
  hint,
  url,
  onToggle,
  pending,
  on,
  off,
  confirmOn,
}: {
  label: string;
  hint: string;
  url: string | null;
  onToggle: (on: boolean) => void;
  pending: boolean;
  /** e.g. 生成只读链接 */
  on: string;
  /** e.g. 关闭只读链接 */
  off: string;
  confirmOn?: { title: string; description: string };
}) {
  const [copied, setCopied] = useState(false);
  const confirm = useConfirm();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Button
          size="sm"
          variant={url ? "danger-ghost" : "secondary"}
          loading={pending}
          onClick={async () => {
            if (!url && confirmOn && !(await confirm({ title: confirmOn.title, description: confirmOn.description, confirmText: on }))) return;
            onToggle(!url);
          }}
        >
          {url ? off : on}
        </Button>
      </div>
      <p className="text-xs text-ink-3">{hint}</p>
      {url && (
        <div className="flex gap-2">
          <input readOnly value={url} className="zl-field min-w-0 flex-1 rounded-lg px-2 py-1.5 font-mono text-xs" aria-label={label} onFocus={(e) => e.target.select()} />
          <Button
            size="sm"
            variant="secondary"
            aria-label={`复制链接：${label}`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                /* clipboard unavailable: the field can be copied manually */
              }
            }}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            {copied ? "已复制" : ""}
          </Button>
        </div>
      )}
    </div>
  );
}

export function BankSidebar({ bank, origin, me, isAdmin }: { bank: Bank; origin: string; me: string; isAdmin: boolean }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const run = <T,>(fn: () => Promise<{ ok: true; data: T } | { ok: false; message: string }>, ok?: (d: T) => void) =>
    start(async () => {
      setMsg(null);
      const res = await fn();
      if (!res.ok) return setMsg({ tone: "error", text: res.message });
      ok?.(res.data);
      router.refresh();
    });
  const syncText = (r: { created: number; updated: number; conflicts: number; upstreamArchived: number }) =>
    `新增 ${r.created} 道，更新 ${r.updated} 道${r.conflicts ? `；${r.conflicts} 道你在本地改过，没有覆盖` : ""}${r.upstreamArchived ? `；${r.upstreamArchived} 道已被题库移除（你的副本保留）` : ""}。`;

  return (
    <aside className="space-y-6">
      <section className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <RefreshCw className="size-4 text-pine" aria-hidden="true" />
          {bank.official ? "我的题库" : "订阅"}
        </h2>
        {bank.subscribed ? (
          <>
            <p className="mt-2 text-sm text-ink-3">
              {bank.official ? "已加入我的题库，可以直接练习与考试；题库更新后会自动同步到你的题库（你在本地改过的题不会被覆盖）。" : "题目已复制到你的私人题库。"}
              {!bank.official && (bank.updatesAvailable ? `有 ${bank.updatesAvailable} 项更新可同步。` : "已是最新。")}
              {bank.lastSyncedAt && ` 上次同步：${new Date(bank.lastSyncedAt).toLocaleString("zh-CN")}`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={pending} onClick={() => run(() => callAction(() => syncSubscriptionAction(bank.id)), (r) => setMsg({ tone: "success", text: syncText(r) }))}>
                同步
              </Button>
              <Button
                size="sm"
                variant="danger-ghost"
                loading={pending}
                onClick={async () => {
                  if (await confirm({ title: "覆盖本地修改？", description: "用题库中的最新内容覆盖你在本地改过的副本，学习记录不受影响。", confirmText: "覆盖", tone: "danger" }))
                    run(() => callAction(() => syncSubscriptionAction(bank.id, true)), (r) => setMsg({ tone: "success", text: syncText(r) }));
                }}
              >
                覆盖本地修改
              </Button>
              <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => callAction(() => unsubscribeAction(bank.id)), () => bank.role === "viewer" && router.push("/banks"))}>
                {bank.official ? "移出我的题库" : "取消订阅"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink-3">
              {bank.official ? "加入后，题目进入你的题库参与每日复习、练习与考试；题库更新时自动同步。" : "订阅后，题目会复制到你的私人题库参与每日复习；题库更新时可以一键同步。"}
            </p>
            <Button size="sm" className="mt-3" variant="primary" loading={pending} onClick={() => run(() => callAction(() => subscribeAction({ bankId: bank.id })), (r) => setMsg({ tone: "success", text: `${bank.official ? "已加入" : "已订阅"}：${syncText(r)}` }))}>
              {bank.official ? "加入我的题库" : "订阅到我的题库"}
            </Button>
          </>
        )}
        {msg && (
          <Alert tone={msg.tone} className="mt-3">
            {msg.text}
          </Alert>
        )}
      </section>

      {bank.role === "owner" && (
        <section className="space-y-5 rounded-2xl border border-line bg-surface p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <Link2 className="size-4 text-pine" aria-hidden="true" />
            链接
          </h2>
          <LinkRow
            label="公开分享（只读）"
            on="生成只读链接"
            off="关闭只读链接"
            hint="任何拿到链接的人都能阅读题目和答案，登录后可订阅。关闭后链接立即失效。"
            url={bank.shareToken ? `${origin}/s/${bank.shareToken}` : null}
            pending={pending}
            onToggle={(on) => run(() => callAction(() => setBankLinkAction(bank.id, "share", on)))}
          />
          <LinkRow
            label="邀请协作者"
            on="生成编辑邀请"
            off="关闭编辑邀请"
            confirmOn={{ title: "生成编辑邀请链接？", description: "拿到这个链接并登录的人都会成为编辑者，可以添加和修改这个题库的题目。只发给要一起维护的人，邀请完成后记得关闭。" }}
            hint="已登录的人打开链接即可成为编辑者，能添加和修改题目。邀请完成后建议关闭。"
            url={bank.inviteToken ? `${origin}/banks/join/${bank.inviteToken}` : null}
            pending={pending}
            onToggle={(on) => run(() => callAction(() => setBankLinkAction(bank.id, "invite", on)))}
          />
        </section>
      )}

      {bank.role === "owner" && isAdmin && <OfficialSettings bank={bank} />}

      {/* An official bank's readers are not listed; its maintainers are, to its editors. */}
      {(!bank.official || bank.role === "owner" || bank.role === "editor") && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-semibold">成员（{bank.members.length}）</h2>
          <ul className="mt-3 space-y-2">
            {bank.members.map((m) => (
              <li key={m.userId} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {m.name}
                  {m.userId === me && <span className="text-ink-3">（我）</span>}
                </span>
                {bank.role === "owner" && m.role !== "owner" ? (
                  <>
                    <Select aria-label={`${m.name} 的角色`} value={m.role} className="h-8 w-auto! text-xs" onChange={(e) => run(() => callAction(() => setMemberRoleAction(bank.id, m.userId, e.target.value as "editor" | "viewer")))}>
                      <option value="editor">编辑者</option>
                      <option value="viewer">只读</option>
                    </Select>
                    <Button size="sm" variant="danger-ghost" onClick={() => run(() => callAction(() => removeMemberAction(bank.id, m.userId)))}>
                      移除
                    </Button>
                  </>
                ) : (
                  <Badge tone={m.role === "owner" ? "pine" : "outline"}>{ROLE[m.role]}</Badge>
                )}
              </li>
            ))}
          </ul>
          {bank.role && bank.role !== "owner" && (
            <Button size="sm" variant="danger-ghost" className="mt-3" loading={pending} onClick={() => run(() => callAction(() => removeMemberAction(bank.id, me)), () => router.push("/banks"))}>
              退出这个题库
            </Button>
          )}
        </section>
      )}

      {bank.role === "owner" && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="mb-3 font-semibold">设置</h2>
          <CreateBankForm bank={bank} />
          <Button
            variant="danger"
            size="sm"
            className="mt-5"
            loading={pending}
            onClick={async () => {
              if (await confirm({ title: "删除这个共享题库？", description: "订阅者已复制到私人题库的题目会保留。", confirmText: "删除", tone: "danger" }))
                run(() => callAction(() => deleteBankAction(bank.id)), () => router.push("/banks"));
            }}
          >
            删除题库
          </Button>
        </section>
      )}
    </aside>
  );
}

/** Administrators: list the bank in the 题库广场 and the first-run setup, under a direction. */
function OfficialSettings({ bank }: { bank: Bank }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [official, setOfficial] = useState(bank.official);
  const [category, setCategory] = useState(bank.category);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const save = (next: { official: boolean; category: string }) =>
    start(async () => {
      setMsg(null);
      const res = await callAction(() => setBankOfficialAction(bank.id, next));
      if (!res.ok) return setMsg({ tone: "error", text: res.message });
      setMsg({ tone: "success", text: next.official ? "已列入题库广场，所有用户都能加入。" : "已从题库广场移除；已加入的用户保留各自的副本。" });
      router.refresh();
    });
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        <BadgeCheck className="size-4 text-pine" aria-hidden="true" />
        官方题库
      </h2>
      <Switch
        checked={official}
        label="列入题库广场"
        description="所有用户都能浏览并一键加入；加入的人在题库更新后自动同步。只有管理员可以设置。"
        disabled={pending}
        onChange={(v) => {
          setOfficial(v);
          if (!v || category.trim()) save({ official: v, category: category.trim() });
        }}
      />
      <Field label="方向" htmlFor="bank-category" hint="新用户首次使用时按方向挑选，例如 前端 / 后端 / 计算机基础">
        <Input id="bank-category" value={category} maxLength={20} onChange={(e) => setCategory(e.target.value)} placeholder="例如：前端" />
      </Field>
      <Button size="sm" variant="primary" loading={pending} disabled={!official || category.trim() === bank.category} onClick={() => save({ official, category: category.trim() })}>
        保存方向
      </Button>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </section>
  );
}
