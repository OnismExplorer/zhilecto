import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { AuthCard } from "@/features/auth/components/auth-card";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = { title: "设置新密码" };

/**
 * After an administrator reset the password (or created the account), the one-time password only
 * gets the account this far: it must choose its own before using the app.
 */
export default async function PasswordPage() {
  const user = await requireUser();
  if (!user.mustChangePassword) redirect("/today");
  return (
    <AuthCard title="设置新密码" lead={`你正在使用管理员提供的临时密码登录 ${user.email}。请设置一个只有你知道的新密码。`}>
      <NewPasswordForm />
    </AuthCard>
  );
}
