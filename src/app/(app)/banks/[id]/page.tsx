import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { appOrigin } from "@/lib/auth/github";
import { requireUser } from "@/lib/auth/session";
import { withAdmin, withUser } from "@/lib/db";
import { isAdministrator } from "@/features/system/service";
import { getBank, listBankQuestions } from "@/features/banks/service";
import { BankQuestions } from "@/features/banks/components/bank-questions";
import { BankSidebar } from "@/features/banks/components/bank-sidebar";
import { headers } from "next/headers";

export const metadata: Metadata = { title: "共享题库" };

export default async function BankPage({ params }: PageProps<"/banks/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const bank = await getBank(tx, id);
    if (!bank) return null;
    const editor = bank.role === "owner" || bank.role === "editor";
    return { bank, questions: await listBankQuestions(tx, id), archived: editor ? await listBankQuestions(tx, id, { archived: true }) : [] };
  });
  if (!data) notFound();
  const h = await headers();
  const origin = appOrigin(new Request("http://local", { headers: h }));
  const { bank } = data;
  const canEdit = bank.role === "owner" || bank.role === "editor";
  const isAdmin = bank.role === "owner" && (await withAdmin((tx) => isAdministrator(tx, user.id)));
  return (
    <div>
      <BackLink href="/banks">共享题库</BackLink>
      <PageHeader eyebrow={bank.official ? `官方题库${bank.category ? ` · ${bank.category}` : ""}` : `由 ${bank.ownerName} 创建`} title={bank.name} description={bank.description || undefined} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <BankQuestions
          bankId={bank.id}
          canEdit={canEdit}
          questions={data.questions.map((q) => ({ ...q, updatedAt: q.updatedAt.toISOString(), archivedAt: null }))}
          archived={data.archived.map((q) => ({ ...q, updatedAt: q.updatedAt.toISOString(), archivedAt: q.archivedAt?.toISOString() ?? null }))}
        />
        <BankSidebar
          origin={origin}
          me={user.id}
          isAdmin={isAdmin}
          bank={{ ...bank, lastSyncedAt: bank.lastSyncedAt?.toISOString() ?? null, members: bank.members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })) }}
        />
      </div>
    </div>
  );
}
