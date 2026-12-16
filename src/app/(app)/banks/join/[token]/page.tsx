import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { peekInvite } from "@/features/banks/service";
import { JoinBankButton } from "@/features/banks/components/join-bank-button";

export const metadata: Metadata = { title: "加入共享题库" };

export default async function JoinBankPage({ params }: PageProps<"/banks/join/[token]">) {
  const { token } = await params;
  const user = await getSessionUser();
  // Opened before signing in: back here afterwards, so the invitation is not lost.
  if (!user) redirect(`/login?next=${encodeURIComponent(`/banks/join/${token}`)}`);
  if (user.mustChangePassword) redirect("/password");
  const bank = /^[\w-]{16,64}$/.test(token) ? await peekInvite(user.id, token) : null;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="加入共享题库" />
      {!bank ? (
        <Alert tone="error">邀请链接无效或已被关闭，请向题库创建者索取新的链接。</Alert>
      ) : (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div className="text-lg font-semibold">{bank.name}</div>
          {bank.description && <p className="text-sm text-ink-3">{bank.description}</p>}
          <p className="text-sm text-ink-2">
            加入后你将成为<strong>编辑者</strong>：可以查看、添加和修改这个题库的题目。你的私人题库和学习记录不会与其他成员共享。
          </p>
          <JoinBankButton token={token} already={bank.role === "owner" || bank.role === "editor" ? bank.id : null} />
        </div>
      )}
    </div>
  );
}
