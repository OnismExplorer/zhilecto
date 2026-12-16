import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { peekGroupInvite } from "@/features/groups/service";
import { MAX_MEMBERS } from "@/features/groups/together";
import { JoinGroupButton } from "@/features/groups/components/join-group-button";

export const metadata: Metadata = { title: "加入学习小组" };

export default async function JoinGroupPage({ params }: PageProps<"/groups/join/[token]">) {
  const { token } = await params;
  const user = await getSessionUser();
  // Opened before signing in: back here afterwards, so the invite is not lost.
  if (!user) redirect(`/login?next=${encodeURIComponent(`/groups/join/${token}`)}`);
  if (user.mustChangePassword) redirect("/password");
  const invite = /^[\w-]{16,64}$/.test(token) ? await peekGroupInvite(user.id, token) : null;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="加入学习小组" />
      {!invite ? (
        <Alert tone="error">邀请链接无效或已被组长关闭，请向组长要一个新的链接。</Alert>
      ) : (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div>
            <div className="text-lg font-semibold">{invite.name}</div>
            <p className="mt-1 text-sm text-ink-3">
              组长 {invite.ownerName} · {invite.memberCount} / {MAX_MEMBERS} 人
            </p>
          </div>
          <p className="text-sm text-ink-2">
            加入后，组员能看到你每天学没学、学了几次、连续几天和本周次数；你的题目、答案和对错不会被看到。可以随时退出。
          </p>
          {invite.member ? (
            <Link href={`/groups/${invite.id}`} className={buttonClass("primary")}>
              你已在小组里，打开小组
            </Link>
          ) : invite.full ? (
            <Alert tone="info">这个小组已经满员了。</Alert>
          ) : (
            <JoinGroupButton token={token} askName={!user.displayName?.trim()} />
          )}
        </div>
      )}
    </div>
  );
}
