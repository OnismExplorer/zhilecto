import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, Library, Link2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { WatercolorBloom } from "@/components/ui/nature";
import { getSessionUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "随手收题", robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
const URL_RE = /https?:\/\/[^\s<>"'，。；、）)]+/;

/**
 * 随手收题: what another app shared to 知拾 (the system share sheet, see the manifest's
 * share_target) — a passage, a question, a link — becomes a question or a note, one tap away.
 */
export default async function CapturePage({ searchParams }: PageProps<"/capture">) {
  const sp = await searchParams;
  const title = one(sp.title).slice(0, 200);
  const raw = one(sp.text).slice(0, 5000);
  // Many apps put the link in the text; take it out as the source.
  const url = one(sp.url) || raw.match(URL_RE)?.[0] || "";
  const text = (url ? raw.replace(url, "") : raw).trim();
  const user = await getSessionUser();
  if (!user) {
    const qs = new URLSearchParams(Object.entries({ title, text: raw, url: one(sp.url) }).filter(([, v]) => v)).toString();
    redirect(`/login?next=${encodeURIComponent(`/capture${qs ? `?${qs}` : ""}`)}`);
  }
  const body = text || title;
  const source = /^https?:\/\//.test(url) ? url.slice(0, 2000) : "";
  const question = new URLSearchParams(Object.entries({ prompt: body, source }).filter(([, v]) => v)).toString();
  const note = new URLSearchParams(
    Object.entries({ title: title || body.split("\n")[0].slice(0, 60), body: title && text ? text : body === title ? "" : body, source }).filter(([, v]) => v),
  ).toString();

  return (
    <div className="relative min-h-dvh overflow-hidden bg-paper">
      <WatercolorBloom tone="meadow" className="-top-32 -right-24 size-[26rem]" />
      <header className="relative mx-auto flex h-16 max-w-2xl items-center px-4 sm:px-6">
        <Link href="/today" className="flex items-center gap-2">
          <span className="brand-mark inline-flex">
            <Image src="/brand/zhilecto-mark.png" alt="" width={30} height={23} />
          </span>
          <span className="font-semibold tracking-[0.08em]">知拾</span>
        </Link>
      </header>
      <main className="relative mx-auto max-w-2xl px-4 pt-6 pb-16 sm:px-6">
        <p className="text-meta font-medium text-pine">随手收题</p>
        <h1 className="mt-1.5 text-title font-semibold tracking-tight">{body || source ? "收到一段内容，要怎么收起来？" : "想收点什么？"}</h1>
        <section className="mt-6 animate-reveal rounded-card border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-md)] sm:p-6">
          {title && title !== body && <h2 className="text-lead font-semibold">{title}</h2>}
          {body ? (
            <p className="mt-1 line-clamp-[12] text-body leading-relaxed whitespace-pre-wrap text-ink-2">{body}</p>
          ) : (
            <p className="text-body text-ink-3">{source ? "没有收到文字，只有一个链接。" : "还没有收到内容。可以直接新建，或在其他应用里用系统分享菜单发到知拾。"}</p>
          )}
          {source && (
            <a href={source} target="_blank" rel="noopener noreferrer nofollow" className="mt-4 flex items-center gap-1.5 text-sm break-all text-pine hover:underline">
              <Link2 className="size-4 shrink-0" aria-hidden="true" />
              {source}
            </a>
          )}
        </section>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Link href={`/questions/new?${question}`} className={buttonClass("primary", "lg", "w-full")}>
            <Library className="size-4" aria-hidden="true" />
            录成一道题
          </Link>
          <Link href={`/knowledge/new?${note}`} className={buttonClass("secondary", "lg", "w-full")}>
            <BookOpen className="size-4" aria-hidden="true" />
            记成知识点
          </Link>
        </div>
        {(body || source) && <p className="mt-4 text-sm text-ink-3">打开的表单已经填好这段内容和来源链接，补上答案或整理一下再保存。</p>}
      </main>
    </div>
  );
}
