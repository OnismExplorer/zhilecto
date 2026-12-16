import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { peekPendingSignup } from "@/features/auth/recovery";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = { title: "完成注册" };

/**
 * Opened from the confirmation email. The account is created by the button, not by opening the
 * page, so a mail scanner that fetches the link creates nothing.
 */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  const pending = typeof token === "string" ? await peekPendingSignup(token) : null;
  if (!pending) {
    return (
      <AuthCard title="链接已失效" lead="验证链接 24 小时内有效；重新发送后，之前的链接也会失效。已经完成注册的话，直接登录即可。">
        <div className="flex flex-col gap-3">
          <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
            去登录
          </Link>
          <Link href="/register" className={buttonClass("secondary", "lg", "w-full")}>
            重新注册
          </Link>
        </div>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="完成注册" lead={<>确认使用 <span className="font-medium break-all text-ink">{pending.email}</span> 创建知拾账号{pending.name ? `（${pending.name}）` : ""}。</>}>
      <ConfirmForm token={token as string} />
    </AuthCard>
  );
}
