"use client";

import { useState, useTransition } from "react";
import { Switch } from "@/components/ui/choice";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { callAction, type ActionResult } from "@/lib/result";
import type { ModelSettingsView, ModelSummary, AccessRequest } from "../model-settings";
import { requestModelAction, reviewModelAction, saveModelAction, selectModelAction } from "../model-settings-actions";
import { DEFAULT_BASE_URLS, MODEL_PROTOCOLS, MODEL_PROTOCOL_LABELS, type ModelProtocol } from "../protocol";

function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const run = (action: () => Promise<ActionResult<unknown>>, success: string, onSuccess?: () => void) => {
    setNotice(null);
    start(async () => {
      const res = await callAction(action);
      setNotice({ ok: res.ok, message: res.ok ? success : res.message });
      if (res.ok) { onSuccess?.(); router.refresh(); }
    });
  };
  return { pending, run, feedback: notice ? <div role="status"><Alert tone={notice.ok ? "success" : "error"}>{notice.message}</Alert></div> : null };
}

function ModelForm({ scope, initial }: { scope: "personal" | "system"; initial: ModelSummary | null }) {
  const [model, setModel] = useState(initial?.model || "claude-opus-5-5");
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl || "");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [provider, setProvider] = useState<ModelProtocol>(initial?.provider ?? "anthropic");
  const { pending, run, feedback } = useSave();
  const prefix = `model-${scope}`;
  return <form className="mt-4 space-y-4" onSubmit={(e) => {
    e.preventDefault();
    run(() => saveModelAction({ scope, model, baseUrl, apiKey, enabled, provider }), scope === "personal" ? "个人模型已保存并选用。" : "共享模型已保存。", () => setApiKey(""));
  }}>
    <p className="text-sm text-ink-3">按服务商选择接口协议。密钥加密保存，保存后不回显。</p>
    <Field label="接口协议" htmlFor={`${prefix}-provider`} hint={provider === "openai-compatible" ? "适用于使用 max_tokens 参数的 OpenAI 兼容服务，需填写服务商的 API 基础地址。" : "模型名称需与所选服务支持的模型标识一致。"}>
      <Select id={`${prefix}-provider`} value={provider} onChange={(e) => setProvider(e.target.value as ModelProtocol)}>
        {MODEL_PROTOCOLS.map((value) => <option key={value} value={value}>{MODEL_PROTOCOL_LABELS[value]}</option>)}
      </Select>
    </Field>
    <Field label="模型名称" htmlFor={`${prefix}-name`} required>
      <Input id={`${prefix}-name`} value={model} onChange={(e) => setModel(e.target.value)} required maxLength={200} />
    </Field>
    <Field label="服务地址" htmlFor={`${prefix}-url`} hint={<span className="break-words [overflow-wrap:anywhere]">留空使用 {DEFAULT_BASE_URLS[provider]}。填写 API 基础地址（含版本路径），个人使用其他地址需由管理员开放。</span>}>
      <Input id={`${prefix}-url`} type="url" placeholder={DEFAULT_BASE_URLS[provider]} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} maxLength={500} />
    </Field>
    <Field label="API 密钥" htmlFor={`${prefix}-key`} hint={initial?.hasKey ? "已保存密钥。留空保留原密钥，更换协议或地址需重新填写。" : "首次保存需要填写密钥。"}>
      <Input id={`${prefix}-key`} type="password" autoComplete="new-password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required={!initial?.hasKey} maxLength={2000} />
    </Field>
    <Switch checked={enabled} onChange={setEnabled} label={`启用${scope === "system" ? "共享" : "个人"}模型`} />
    {feedback}
    <Button type="submit" variant="primary" loading={pending}>保存{scope === "system" ? "共享" : "个人"}模型</Button>
  </form>;
}

const REQUEST_STATUS = { pending: "待审批", approved: "已通过", rejected: "未通过 / 已撤销" } as const;

/**
 * Which model the AI features actually use right now, or null when none can be used. The personal
 * row's source says which one was chosen; the shared one only counts once it is configured and
 * enabled (an approval alone grants the right, not a working model).
 */
function currentSource(view: ModelSettingsView, granted: boolean): "personal" | "system" | null {
  if (view.personal?.source === "personal") return view.personal.enabled && view.personal.hasKey ? "personal" : null;
  return granted && view.sharedAvailable ? "system" : null;
}

function SharedAccess({ view }: { view: ModelSettingsView }) {
  const { pending, run, feedback } = useSave();
  const [reason, setReason] = useState("");
  const request = view.requests[0];
  const granted = view.admin || request?.status === "approved";
  const source = currentSource(view, granted);
  const selected = view.personal?.source !== "personal";
  return <section className="border-t border-line py-6" aria-labelledby="shared-model-heading">
    <h2 id="shared-model-heading" className="font-semibold">管理员共享模型</h2>
    <p className="mt-2 text-sm text-ink-3">普通用户需提交申请，审批通过后获得使用资格；管理员启用共享模型后才能实际使用。</p>
    <dl className="mt-3 space-y-1 text-sm">
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-ink-3">共享服务：</dt>
        <dd>{view.sharedAvailable ? `可用 · ${view.shared!.model}（${MODEL_PROTOCOL_LABELS[view.shared!.provider]}）` : "管理员尚未启用"}</dd>
      </div>
      {!view.admin && request && <div className="flex flex-wrap gap-x-2">
        <dt className="text-ink-3">申请状态：</dt>
        <dd>{REQUEST_STATUS[request.status]}{request.status === "approved" && "（已获得使用资格）"}{request.reviewNote && ` · ${request.reviewNote}`}</dd>
      </div>}
      {source && <div className="flex flex-wrap gap-x-2">
        <dt className="text-ink-3">当前来源：</dt>
        <dd>{source === "system" ? "管理员共享模型" : "个人模型"}</dd>
      </div>}
    </dl>
    {granted && !view.sharedAvailable && <div className="mt-4"><Alert tone="info" title={view.admin ? "共享模型还没有启用" : "资格已通过，等待管理员启用共享模型"}>
      {view.admin ? "在后台 · AI 模型中配置并启用共享模型后，获批的用户即可使用。" : "管理员启用共享模型后，无需重新申请即可在这里使用。在此之前，可以先配置自己的模型。"}
    </Alert></div>}
    {granted ? view.sharedAvailable && <div className="mt-4">
      <Button disabled={source === "system"} loading={pending} onClick={() => run(() => selectModelAction("system"), "已切换到共享模型。")}>{source === "system" ? "正在使用共享模型" : "使用共享模型"}</Button>
    </div> : request?.status !== "pending" ? <form className="mt-4 space-y-3" onSubmit={(e) => {
      e.preventDefault(); run(() => requestModelAction(reason), view.sharedAvailable ? "申请已提交，请等待管理员审批。" : "申请已提交。审批通过后获得使用资格，管理员启用共享模型后即可使用。", () => setReason(""));
    }}>
      <Field label="申请用途" htmlFor="model-request-reason" hint={view.sharedAvailable ? "说明用途，5–1000 字。" : "说明用途，5–1000 字。共享模型尚未启用，也可以先申请资格。"}>
        <Textarea id="model-request-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5} maxLength={1000} />
      </Field>
      <Button type="submit" variant="primary" loading={pending}>{request ? "重新申请" : "提交使用申请"}</Button>
    </form> : null}
    {view.personal?.hasKey && <div className="mt-3"><Button disabled={!selected} loading={pending} onClick={() => run(() => selectModelAction("personal"), "已切换到个人模型。")}>使用个人模型</Button></div>}
    <div className="mt-3">{feedback}</div>
  </section>;
}

function ReviewRequest({ request, sharedAvailable }: { request: AccessRequest; sharedAvailable: boolean }) {
  const [note, setNote] = useState("");
  const { pending, run, feedback } = useSave();
  return <li className="space-y-3 border-t border-line py-4">
    <p className="break-all text-sm font-medium">{request.email} <span className="font-normal text-ink-3">· {REQUEST_STATUS[request.status]}</span></p>
    <p className="whitespace-pre-wrap break-words text-sm">{request.reason}</p>
    {request.reviewNote && <p className="text-sm text-ink-3">审批意见：{request.reviewNote}</p>}
    <Field label="审批意见（可选）" htmlFor={`review-${request.userId}`}>
      <Input id={`review-${request.userId}`} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
    </Field>
    {!sharedAvailable && request.status !== "rejected" && <p className="text-sm text-ink-3">{request.status === "approved" ? "已批准，但" : "批准后对方只获得使用资格："}共享模型尚未配置或启用，对方暂时还用不了；在上方配置并启用后即可使用。</p>}
    <div className="flex gap-3">
      {request.status !== "approved" && <Button variant="primary" loading={pending} onClick={() => run(() => reviewModelAction({ userId: request.userId, status: "approved", note }), sharedAvailable ? "已批准共享模型使用权限。" : "已批准使用资格。共享模型启用后，对方即可使用。")}>批准</Button>}
      {request.status !== "rejected" && <Button variant="danger" loading={pending} onClick={() => run(() => reviewModelAction({ userId: request.userId, status: "rejected", note }), "共享模型权限已拒绝或撤销。")}>{request.status === "approved" ? "撤销权限" : "拒绝"}</Button>}
    </div>
    {feedback}
  </li>;
}

/** 我的模型 and the request to use the shared one: what one learner configures for themselves. */
export function ModelSettings({ view }: { view: ModelSettingsView }) {
  return <div className="space-y-2">
    <section className="border-t border-line py-6" aria-labelledby="personal-model-heading">
      <h2 id="personal-model-heading" className="font-semibold">我的模型</h2>
      <p className="mt-2 text-sm text-ink-3">配置自己的模型后可直接使用，仅对当前账号生效。保存后自动选用个人模型。</p>
      <ModelForm scope="personal" initial={view.personal} />
    </section>
    <SharedAccess view={{ ...view, requests: view.admin ? [] : view.requests }} />
  </div>;
}

/** Administrators: the shared model everyone may apply for, and the applications. */
export function SharedModelAdmin({ view }: { view: ModelSettingsView }) {
  const pending = view.requests.filter((r) => r.status === "pending").length;
  return <div className="space-y-2">
    <section className="py-2" aria-labelledby="shared-config-heading">
      <h3 id="shared-config-heading" className="font-semibold">共享模型配置</h3>
      <p className="mt-2 text-sm text-ink-3">配置后，普通用户可以申请使用；通过审批的用户共用这一个模型与密钥（不会看到地址和密钥）。</p>
      <ModelForm scope="system" initial={view.shared} />
    </section>
    <section className="border-t border-line py-6" aria-labelledby="model-requests-heading">
      <h3 id="model-requests-heading" className="font-semibold">使用申请{pending ? `（${pending} 条待审批）` : ""}</h3>
      {view.requests.length ? <ul className="mt-3">{view.requests.map((request) => <ReviewRequest key={request.userId} request={request} sharedAvailable={view.sharedAvailable} />)}</ul> : <p className="mt-3 text-sm text-ink-3">暂无申请。普通用户提交的申请会出现在这里。</p>}
    </section>
  </div>;
}
