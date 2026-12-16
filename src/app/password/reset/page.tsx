import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { peekPasswordReset } from "@/features/auth/recovery";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "重置密码" };

/** Opened from the reset email. Showing the page spends nothing; saving the new password does. */
export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  const reset = typeof token === "string" ? await peekPasswordReset(token) : null;
  if (!reset) {
    return (
      <AuthCard title="链接已失效" lead="重置链接 30 分钟内有效，并且只能使用一次。请重新申请。">
        <Link href="/password/forgot" className={buttonClass("primary", "lg", "w-full")}>
          重新申请
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="设置新密码" lead={`为 ${reset.email} 设置一个新密码。保存后其他设备会退出登录。`}>
      <ResetForm token={token as string} email={reset.email} />
    </AuthCard>
  );
}
