"use client";

import { Check, Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { QrCode } from "@/components/ui/qr-code";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { confirmTwoFactorAction, disableTwoFactorAction, regenerateRecoveryCodesAction, startTwoFactorAction } from "@/features/auth/account-actions";

type Status = { enabled: boolean; since: string | null; recoveryLeft: number };

/** Recovery codes, shown once: copy them or save them as a text file. */
function RecoveryCodes({ codes, email }: { codes: string[]; email: string }) {
  const [copied, setCopied] = useState(false);
  const text = `知拾 两步验证恢复码（${email}）\n每个恢复码只能使用一次。\n\n${codes.join("\n")}\n`;
  return (
    <div className="space-y-3">
      <Alert tone="warning">恢复码只显示这一次。手机丢失或换机时，可以用其中一个代替验证码登录。请保存在安全的地方。</Alert>
      <ol className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-paper-2 p-3 font-mono text-sm" data-testid="recovery-codes">
        {codes.map((c) => (
          <li key={c} className="text-center select-all">
            {c}
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              // Clipboard blocked: the codes stay selectable.
            }
          }}
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "已复制" : "复制全部"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
            a.download = "知拾-恢复码.txt";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          }}
        >
          <Download className="size-4" aria-hidden="true" />
          下载
        </Button>
      </div>
    </div>
  );
}

/** Turning it on: the password again, the QR code to scan, the first code, then the recovery codes. */
function EnableDialog({ open, onClose, hasPassword, email }: { open: boolean; onClose: () => void; hasPassword: boolean; email: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "scan" | "codes">("password");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, start] = useTransition();
  const begin = () =>
    start(async () => {
      setError(null);
      const res = await callAction(() => startTwoFactorAction({ password }));
      if (!res.ok) return setError({ message: res.message, field: res.fieldErrors?.password });
      setSetup(res.data);
      setStep("scan");
    });
  const finish = () => {
    const done = step === "codes";
    onClose();
    setStep("password");
    setPassword("");
    setSetup(null);
    setCode("");
    setCodes([]);
    setError(null);
    if (done) router.refresh();
  };
  return (
    <Dialog
      open={open}
      onClose={finish}
      dismissible={!pending}
      size="sm"
      title={step === "codes" ? "保存恢复码" : "开启两步验证"}
      description={
        step === "password"
          ? hasPassword
            ? "先输入登录密码，确认是你本人在操作。"
            : "准备好手机上的验证器 App，下一步扫描二维码。"
          : step === "scan"
            ? "用验证器 App（Google Authenticator、Microsoft Authenticator、1Password 等）扫描二维码，再输入 App 显示的 6 位数字。"
            : undefined
      }
      footer={
        step === "password" ? (
          <>
            <Button variant="ghost" onClick={finish}>
              取消
            </Button>
            <Button variant="primary" loading={pending} disabled={hasPassword && !password} onClick={begin}>
              下一步
            </Button>
          </>
        ) : step === "scan" ? (
          <>
            <Button variant="ghost" onClick={finish} disabled={pending}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={!setup || code.replace(/\s/g, "").length !== 6}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await callAction(() => confirmTwoFactorAction({ code }));
                  if (!res.ok) return setError({ message: res.message, field: res.fieldErrors?.code });
                  setCodes(res.data.codes);
                  setStep("codes");
                })
              }
            >
              开启
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={finish}>
            我已保存
          </Button>
        )
      }
    >
      {step === "password" && (
        <div className="space-y-3">
          {error && !error.field && <Alert tone="error">{error.message}</Alert>}
          {hasPassword ? (
            <Field label="登录密码" htmlFor="totp-password" error={error?.field}>
              <Input id="totp-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
            </Field>
          ) : (
            <p className="text-sm text-ink-2">
              将为 <span className="font-medium break-all text-ink">{email}</span> 开启两步验证。
            </p>
          )}
        </div>
      )}
      {step === "scan" && (
        <div className="space-y-4">
          {error && !error.field && <Alert tone="error">{error.message}</Alert>}
          {setup && (
            <>
              <div className="flex justify-center">
                <QrCode value={setup.uri} label="验证器 App 扫描的二维码" className="size-48 rounded-xl border border-line" />
              </div>
              <div className="text-center text-xs text-ink-3">
                无法扫描？在 App 中手动输入密钥：
                <code className="mt-1 block font-mono text-sm break-all text-ink select-all" data-testid="totp-secret">
                  {setup.secret.match(/.{1,4}/g)?.join(" ")}
                </code>
              </div>
              <Field label="验证码" htmlFor="totp-code" error={error?.field}>
                <Input
                  id="totp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  placeholder="6 位数字"
                  className="text-center font-mono text-lg tracking-[0.4em] placeholder:font-sans placeholder:text-base placeholder:tracking-normal"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
            </>
          )}
        </div>
      )}
      {step === "codes" && <RecoveryCodes codes={codes} email={email} />}
    </Dialog>
  );
}

/** A code from the app (or a recovery code), and for turning it off the password too. */
function CodeDialog({
  open,
  onClose,
  mode,
  hasPassword,
  email,
}: {
  open: boolean;
  onClose: () => void;
  mode: "disable" | "regenerate";
  hasPassword: boolean;
  email: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    onClose();
    setCode("");
    setPassword("");
    setErrors({});
    setError(null);
    if (codes) router.refresh();
    setCodes(null);
  };
  const disable = mode === "disable";
  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!pending}
      size="sm"
      title={codes ? "新的恢复码" : disable ? "关闭两步验证" : "重新生成恢复码"}
      description={codes ? undefined : disable ? "关闭后，登录只需要密码。" : "生成后，之前的恢复码全部失效。"}
      footer={
        codes ? (
          <Button variant="primary" onClick={close}>
            我已保存
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={pending}>
              取消
            </Button>
            <Button
              variant={disable ? "destructive" : "primary"}
              loading={pending}
              disabled={!code || (disable && hasPassword && !password)}
              onClick={() =>
                start(async () => {
                  setErrors({});
                  setError(null);
                  if (disable) {
                    const res = await callAction(() => disableTwoFactorAction({ code, password }));
                    if (!res.ok) {
                      setErrors(res.fieldErrors ?? {});
                      if (!res.fieldErrors) setError(res.message);
                      return;
                    }
                    toast({ tone: "success", title: "两步验证已关闭" });
                    close();
                    router.refresh();
                    return;
                  }
                  const res = await callAction(() => regenerateRecoveryCodesAction({ code }));
                  if (!res.ok) {
                    setErrors(res.fieldErrors ?? {});
                    if (!res.fieldErrors) setError(res.message);
                    return;
                  }
                  setCodes(res.data.codes);
                })
              }
            >
              {disable ? "关闭两步验证" : "生成"}
            </Button>
          </>
        )
      }
    >
      {codes ? (
        <RecoveryCodes codes={codes} email={email} />
      ) : (
        <div className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="验证码" htmlFor={`${mode}-code`} hint="验证器 App 中的 6 位数字，或一个恢复码" error={errors.code}>
            <Input id={`${mode}-code`} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} autoFocus />
          </Field>
          {disable && hasPassword && (
            <Field label="登录密码" htmlFor="disable-password" error={errors.password}>
              <Input id="disable-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
}

/**
 * 两步验证 in 账号与安全: off, with a way to turn it on; or on, with how many recovery codes are left,
 * new recovery codes, and turning it off.
 */
export function TwoFactorSettings({ status, hasPassword, email }: { status: Status; hasPassword: boolean; email: string }) {
  const [open, setOpen] = useState<"enable" | "disable" | "regenerate" | null>(null);
  return (
    <div className="space-y-3" data-testid="two-factor">
      {status.enabled ? (
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-pine" aria-hidden="true" />
          <div className="min-w-0 text-sm">
            <div className="font-medium">已开启</div>
            <div className={`text-xs ${status.recoveryLeft <= 2 ? "text-again" : "text-ink-3"}`}>
              登录时需要验证器 App 中的验证码 · 剩余 {status.recoveryLeft} 个恢复码
              {status.recoveryLeft <= 2 && "，建议重新生成"}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <ShieldOff className="mt-0.5 size-5 shrink-0 text-ink-3" aria-hidden="true" />
          <div className="text-sm">
            <div className="font-medium">未开启</div>
            <div className="text-xs text-ink-3">开启后，用密码或 GitHub 登录时还需要输入验证器 App 中的 6 位验证码。即使密码泄露，别人也登录不了。</div>
          </div>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {status.enabled ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => setOpen("regenerate")}>
              <KeyRound className="size-4" aria-hidden="true" />
              重新生成恢复码
            </Button>
            <Button size="sm" variant="danger-ghost" onClick={() => setOpen("disable")}>
              关闭两步验证
            </Button>
          </>
        ) : (
          <Button size="sm" variant="primary" onClick={() => setOpen("enable")}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            开启两步验证
          </Button>
        )}
      </div>
      <p className="text-xs text-ink-3">在微信小程序中用微信登录不需要验证码。</p>
      <EnableDialog open={open === "enable"} onClose={() => setOpen(null)} hasPassword={hasPassword} email={email} />
      <CodeDialog open={open === "disable"} onClose={() => setOpen(null)} mode="disable" hasPassword={hasPassword} email={email} />
      <CodeDialog open={open === "regenerate"} onClose={() => setOpen(null)} mode="regenerate" hasPassword={hasPassword} email={email} />
    </div>
  );
}
