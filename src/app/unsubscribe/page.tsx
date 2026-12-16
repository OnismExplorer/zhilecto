import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { validUnsubscribe } from "@/features/engagement/winback";
import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata: Metadata = { title: "退订提醒邮件" };

/** Opened from a 唤回 email's unsubscribe link; works without signing in. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { u, s } = await searchParams;
  const userId = validUnsubscribe({ u, s });
  if (!userId) {
    return (
      <AuthCard title="链接无效" lead="这个退订链接不完整或已被修改。登录后可以在「设置 → 每日提醒」中关闭「久未学习时提醒我」。">
        <Link href="/manage/settings" className={buttonClass("primary", "lg", "w-full")}>
          前往设置
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="退订久未学习提醒" lead="你离开几天后，知拾会发邮件提醒你回来（每轮最多 3 封）。退订后不再发送。">
      <UnsubscribeForm u={userId} s={s as string} />
    </AuthCard>
  );
}
