import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { appOrigin } from "@/lib/auth/github";
import { requireUser } from "@/lib/auth/session";
import { groupBoard } from "@/features/groups/service";
import { GroupBoardView } from "@/features/groups/components/group-board";
import { GroupPanel } from "@/features/groups/components/group-panel";

export const metadata: Metadata = { title: "学习小组" };

export default async function GroupPage({ params }: PageProps<"/groups/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const board = await groupBoard(user.id, id);
  if (!board) notFound();
  const origin = appOrigin(new Request("http://local", { headers: await headers() }));
  return (
    <div>
      <BackLink href="/groups">学习小组</BackLink>
      <PageHeader eyebrow="学习小组" title={board.name} />
      {!user.displayName?.trim() && (
        <Alert tone="info" className="mb-6" actions={<Link href="/manage/settings/account" className={buttonClass("secondary", "sm")}>设置昵称</Link>}>
          你还没有昵称，队友看到的是「{board.members.find((m) => m.isMe)?.name}」。
        </Alert>
      )}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <GroupBoardView board={board} />
        <GroupPanel board={board} origin={origin} />
      </div>
    </div>
  );
}
