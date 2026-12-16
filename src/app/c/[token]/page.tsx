import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { WatercolorBloom } from "@/components/ui/nature";
import { appOrigin } from "@/lib/auth/github";
import { getSessionUser } from "@/lib/auth/session";
import { publicCard } from "@/features/share/service";
import { cardHeadline as headline, inviteLine } from "@/features/share/card-canvas";
import { ShareCardCanvas } from "@/features/share/components/share-card";
import { periodName } from "@/features/share/recap-text";

const valid = (token: string) => /^[\w-]{16,64}$/.test(token);


export async function generateMetadata({ params }: PageProps<"/c/[token]">): Promise<Metadata> {
  const { token } = await params;
  const card = valid(token) ? await publicCard(token) : null;
  if (!card) return { title: "知拾", robots: { index: false, follow: false } };
  return {
    title: headline(card.data),
    description: inviteLine(card.data),
    robots: { index: false, follow: false },
    openGraph: { title: headline(card.data), description: inviteLine(card.data), siteName: "知拾" },
  };
}

/** A shared result, for anyone with the link: the card, what it says, and a way in. */
export default async function SharedCardPage({ params }: PageProps<"/c/[token]">) {
  const { token } = await params;
  if (!valid(token)) notFound();
  const card = await publicCard(token);
  if (!card) notFound();
  const user = await getSessionUser();
  const origin = appOrigin(new Request("http://local", { headers: await headers() }));
  const d = card.data;
  return (
    <div className="relative min-h-dvh overflow-hidden bg-paper">
      <WatercolorBloom tone="morning" className="-top-32 -right-24 size-[28rem]" />
      <header className="relative mx-auto flex h-16 max-w-4xl items-center px-4 sm:px-6">
        <Link href={user ? "/today" : "/login"} className="flex items-center gap-2">
          <span className="brand-mark inline-flex">
            <Image src="/brand/zhilecto-mark.png" alt="" width={30} height={23} />
          </span>
          <span className="font-semibold tracking-[0.08em]">知拾</span>
        </Link>
      </header>
      <main className="relative mx-auto grid max-w-4xl items-center gap-10 px-4 pt-4 pb-16 sm:px-6 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:gap-14 md:pt-10">
        <div className="mx-auto w-full max-w-[22rem] animate-reveal">
          <ShareCardCanvas data={d} url={`${origin}/c/${token}`} />
        </div>
        <div className="animate-reveal" style={{ ["--i" as string]: 1 }}>
          <p className="text-meta font-medium text-pine">来自知拾的分享</p>
          <h1 className="mt-2 text-title font-semibold tracking-tight sm:text-display">{headline(d)}</h1>
          {d.kind === "practice" && (
            <p className="mt-3 text-body leading-relaxed text-ink-2">
              这次练了 {d.total} 道题，{d.familiar} 道答到「熟悉」{d.accuracy !== null && `，客观题正确率 ${Math.round(d.accuracy * 100)}%`}
              {d.topics.length > 0 && `，主要是「${d.topics.map((t) => t.name).join("」「")}」`}。
            </p>
          )}
          {d.kind === "exam" && (
            <p className="mt-3 text-body leading-relaxed text-ink-2">
              「{d.title}」共 {d.total} 道题，答对 {d.correct} 道{d.score !== null && `，百分制得分 ${d.score}`}
              {d.topics.length > 0 && `，考查「${d.topics.map((t) => t.name).join("」「")}」`}。
            </p>
          )}
          {d.kind === "weekly" && (
            <p className="mt-3 text-body leading-relaxed text-ink-2">
              这一周学习了 {d.activeDays} 天，练了 {d.questions} 道题，{d.familiar} 次答到「熟悉」
              {d.topics.length > 0 && `，最常练的是「${d.topics.map((t) => t.name).join("」「")}」`}。
            </p>
          )}
          {d.kind === "recap" && (
            <p className="mt-3 text-body leading-relaxed text-ink-2">
              {periodName(d)}{d.ongoing ? "至今" : ""}学习了 {d.activeDays} 天，练了 {d.questions} 道题，{d.familiar} 次答到「熟悉」
              {d.bestStreak > 1 && `，最长连续 ${d.bestStreak} 天`}
              {d.topics.length > 0 && `，最常练的是「${d.topics.slice(0, 3).map((t) => t.name).join("」「")}」`}。
            </p>
          )}
          {d.kind === "garden" && (
            <p className="mt-3 text-body leading-relaxed text-ink-2">
              这个月在拾光日历里拾得 {d.picked} 天，{d.reached} 天达到每日目标{d.bloomed > 0 && `，${d.bloomed} 天开了花`}
              {d.best > 1 && `，最长连续 ${d.best} 天`}。每天学一点，日历里就长出一株。
            </p>
          )}
          <p className="mt-6 text-body leading-relaxed text-ink-3">
            知拾是一个面向面试准备的复习工具：把题目和知识点整理在一处，按遗忘规律安排每天的复习，考试、错题本与学习计划帮你把零散的时间变成看得见的进步。
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={user ? "/today" : "/login"} className={buttonClass("primary", "lg")}>
              {user ? "回到我的知拾" : "我也来试试"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
