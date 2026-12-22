import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { AuthCard } from "@/features/auth/components/auth-card";
import { mailConfigured } from "@/lib/mail";
import { supportContact } from "@/lib/support";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "找回密码" };

export default function ForgotPage() {
  if (!mailConfigured()) {
    const contact = supportContact();
    return (
      <AuthCard title="找回密码" lead="此站点没有配置邮件服务，无法通过邮件重置密码。请联系管理员，在后台为你重置密码。">
        {contact && (
          <div className="mb-5 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
            <div className="text-ink-3">联系管理员</div>
            {contact.href ? (
              <a href={contact.href} className="mt-0.5 block font-medium break-all text-pine hover:underline" {...(contact.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
                {contact.text}
              </a>
            ) : (
              <div className="mt-0.5 font-medium break-all text-ink select-all">{contact.text}</div>
            )}
            <p className="mt-1 text-xs text-ink-3">说明你的登录邮箱，管理员会给你一个临时密码，登录后再改成自己的。</p>
          </div>
        )}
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
