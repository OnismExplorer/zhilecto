import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { mailConfigured } from "@/lib/mail";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "找回密码" };

export default function ForgotPage() {
  if (!mailConfigured()) {
    return (
      <AuthCard title="找回密码" lead="此站点没有配置邮件服务，无法通过邮件重置密码。请联系管理员，在后台为你重置密码。">
        <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
          返回登录
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="找回密码" lead="输入注册时使用的邮箱，我们会发送一个重置密码的链接。">
      <ForgotForm />
    </AuthCard>
  );
}
