import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { challengeToken } from "@/features/auth/second-step";
import { findLoginChallenge } from "@/features/auth/two-factor";
import { SecondStepForm } from "./verify-form";

export const metadata: Metadata = { title: "两步验证" };

/** The second step of a sign-in for accounts with two-step verification. */
export default async function VerifyPage() {
  const challenge = await findLoginChallenge(await challengeToken());
  if (!challenge) {
    return (
      <AuthCard title="登录已过期" lead="输入验证码的时间是 10 分钟。请重新登录。">
        <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
          重新登录
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="两步验证"
      lead={
        <>
          打开验证器 App，输入 <span className="font-medium break-all text-ink">{challenge.email}</span> 的 6 位验证码。
        </>
      }
    >
      <SecondStepForm />
    </AuthCard>
  );
}
