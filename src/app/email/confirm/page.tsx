import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { peekEmailChange } from "@/features/auth/email-change";
import { ConfirmEmailForm } from "./confirm-form";

export const metadata: Metadata = { title: "确认新邮箱" };

/**
 * Opened from the message sent to the new address. The change is made by the button, not by
 * opening the page, so a mail scanner that fetches the link changes nothing.
 */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  const change = typeof token === "string" ? await peekEmailChange(token) : null;
  if (!change) {
    return (
      <AuthCard title="链接已失效" lead="确认链接 24 小时内有效；重新发送或取消后，之前的链接也会失效。可以在「账号与安全」中重新申请更换邮箱。">
        <Link href="/manage/settings/account" className={buttonClass("primary", "lg", "w-full")}>
          前往账号与安全
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="确认新邮箱"
      lead={
        <>
          把知拾账号的邮箱从 <span className="font-medium break-all text-ink">{change.from}</span> 改为{" "}
          <span className="font-medium break-all text-ink">{change.to}</span>。
        </>
      }
    >
      <ConfirmEmailForm token={token as string} />
    </AuthCard>
  );
}
