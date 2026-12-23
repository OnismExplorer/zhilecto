"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioCards } from "@/components/ui/choice";
import { callAction } from "@/lib/result";
import { saveDeploymentAction } from "../actions";
import type { DeploymentMode } from "../service";

/** 部署与注册: a private deployment (accounts made by an administrator) or a public system (open sign-up). */
export function DeploymentSettings({ mode: initial, githubSignup }: { mode: DeploymentMode; githubSignup: "off" | "open" | "allowlist" | null }) {
  const router = useRouter();
  const [mode, setMode] = useState(initial);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setNotice(null);
        start(async () => {
          const res = await callAction(() => saveDeploymentAction(mode));
          setNotice(res.ok ? { ok: true, message: mode === "public" ? "已切换为公用系统：登录页现在显示「注册」，任何人都可以用邮箱注册。" : "已切换为私人部署：登录页不再显示注册入口，已有账号照常登录。" } : { ok: false, message: res.message });
          if (res.ok) router.refresh();
        });
      }}
    >
      <RadioCards
        aria-label="部署模式"
        value={mode}
        onChange={setMode}
        options={[
          { value: "private", label: "私人部署", description: "不开放注册。管理员在后台「用户」页发邀请链接（推荐，对方自己注册、设密码），或直接新建账号；已有账号可用邮箱或已绑定的 GitHub 登录。" },
          {
            value: "public",
            label: "公用系统",
            description: `任何人都可以在登录页用邮箱注册${githubSignup === "open" ? "，或用 GitHub 一键注册" : githubSignup === "allowlist" ? "；GitHub 注册仅限服务器白名单中的账号" : ""}。共享 AI 模型仍需申请审批。`,
          },
        ]}
      />
      {notice && (
        <div role="status">
          <Alert tone={notice.ok ? "success" : "error"}>{notice.message}</Alert>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending} disabled={mode === initial}>
          保存部署模式
        </Button>
      </div>
    </form>
  );
}
