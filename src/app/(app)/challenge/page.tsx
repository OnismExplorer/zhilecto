import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowRight, Zap } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { buttonClass } from "@/components/ui/button";
import { appOrigin } from "@/lib/auth/github";
import { requireUser } from "@/lib/auth/session";
import { challengePage, type ChallengePage as ChallengePageData, type ChallengeResult, type ChallengeWeek } from "@/features/challenges/service";
import { Badge } from "@/components/ui/badge";
import { CHALLENGE_MINUTES, CHALLENGE_SIZE, clock, shareText, weekEnd, type Mark } from "@/features/challenges/rules";
import { ShareChallengeButton, StartChallengeButton } from "@/features/challenges/components/challenge-buttons";

export const metadata: Metadata = { title: "每周挑战" };

const SQUARE: Record<Mark, string> = { right: "bg-good", wrong: "bg-again", blank: "bg-line-strong" };
const MARK_LABEL: Record<Mark, string> = { right: "对", wrong: "错", blank: "未答" };

function Squares({ marks }: { marks: Mark[] }) {
  return (
    <span className="inline-flex gap-1" role="img" aria-label={marks.map((m, i) => `第 ${i + 1} 题${MARK_LABEL[m]}`).join("，")}>
      {marks.map((m, i) => (
        <span key={i} className={`size-5 rounded-md ${SQUARE[m]}`} />
      ))}
    </span>
  );
}

const shortLabel = (label: string) => label.replace(/^\d+ 年/, "");

/** 和自己比: the headline of a finished week. */
function SelfCompare({ self }: { self: NonNullable<ChallengePageData["self"]> }) {
  if (self.first) return <p className="text-base font-medium">这是你在这个方向的第一次挑战，下周再来就能看到自己的进步。</p>;
  const score = self.delta > 0 ? `比上次多对 ${self.delta} 道` : self.delta < 0 ? `比上次少对 ${-self.delta} 道` : "和上次对的一样多";
  const time = Math.abs(self.faster) < 5 ? "用时差不多" : self.faster > 0 ? `快了 ${clock(self.faster * 1000)}` : `慢了 ${clock(-self.faster * 1000)}`;
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2 text-base font-medium" data-testid="challenge-self">
        {score}，{time}
        {self.personalBest && <Badge tone="pine">个人最好</Badge>}
      </p>
      <p className="mt-1 text-xs text-ink-3 tabular">
        {self.previous && `上次 ${shortLabel(self.previous.label)}：${self.previous.correct}/${self.previous.total} · ${clock(self.previous.elapsedMs)}`}
        {self.best && !self.personalBest && `；最好 ${shortLabel(self.best.label)}：${self.best.correct}/${self.best.total} · ${clock(self.best.elapsedMs)}`}
      </p>
    </div>
  );
}

/** 我的走势: share right per attempt (one bar each, this week's emphasized). */
function History({ history, week }: { history: ChallengePageData["history"]; week: string }) {
  if (history.length < 2) return null;
  return (
    <figure className="space-y-1.5" aria-label="我的走势">
      <figcaption className="mb-2 text-xs font-medium text-ink-3">我的走势（最近 {history.length} 次）</figcaption>
      {history.map((h) => (
        <div key={h.week} className="grid grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] items-center gap-2 text-xs tabular">
          <span className={h.week === week ? "font-medium text-ink" : "text-ink-3"}>{shortLabel(h.label)}</span>
          <span className="h-2 overflow-hidden rounded-full bg-wash-3" role="img" aria-label={`${h.label} 对了 ${h.correct} / ${h.total}`}>
            <span className={`block h-full rounded-full ${h.week === week ? "bg-pine" : "bg-pine/45"}`} style={{ width: `${h.total ? (h.correct / h.total) * 100 : 0}%` }} />
          </span>
          <span className="text-right text-ink-3">
            {h.correct}/{h.total} · {clock(h.elapsedMs)}
            {!h.counted && " 补"}
          </span>
        </div>
      ))}
    </figure>
  );
}

function othersLine(r: ChallengeResult) {
  if (r.ahead === null) return `本周参与的人还少（${r.participants} 人），暂时不和别人比较。`;
  if (r.scope === "all") return `本周参与的人还少，和这个方向往期的 ${r.pool} 份成绩比：超过了 ${r.ahead}%。`;
  return `超过了本周 ${r.ahead}% 的参与者（共 ${r.participants} 人）。`;
}

export default async function ChallengePage({ searchParams }: PageProps<"/challenge">) {
  const user = await requireUser();
  const { track: wanted } = await searchParams;
  const page = await challengePage(user.id, typeof wanted === "string" ? wanted.slice(0, 20) : "");
  const origin = appOrigin(new Request("http://local", { headers: await headers() }));
  const description = `每周一（北京时间）更新：所有人做同一套 ${CHALLENGE_SIZE} 道题，限时 ${CHALLENGE_MINUTES} 分钟，每个方向每周只能作答一次。先看和上次的自己比进步了多少，再看超过了百分之多少的参与者（本周人少时和往期成绩比），没有名次。完成就有积分，和对错无关；做错的题会进入错题本。`;

  if (!page.track) {
    return (
      <div>
        <PageHeader title="每周挑战" description={description} />
        <EmptyState icon={<Zap className="size-6" aria-hidden="true" />} title="本周还没有挑战"
          actions={
            <Link href="/exams/new" className={buttonClass("secondary")}>
              先自己考一场
            </Link>
          }
        >
          官方题库里有至少 {CHALLENGE_SIZE} 道能自动判分的题后，每周一会自动出题。需要的话可以联系站点管理员准备。
        </EmptyState>
      </div>
    );
  }
  const track = page.track;
  const cur = page.current;
  const result = cur?.result ?? null;
  const share =
    cur && result?.marks ? shareText({ week: cur.week, trackLabel: track.label, marks: result.marks, correct: result.correct, total: result.total, elapsedMs: result.elapsedMs, ahead: result.ahead, scope: result.scope }, `${origin}/challenge`) : null;

  return (
    <div>
      <PageHeader title="每周挑战" description={description} />
      {page.tracks.length > 1 && (
        <NavTabs
          aria-label="方向"
          className="mb-6"
          tabs={page.tracks.map((t) => ({ href: t.track ? `/challenge?track=${encodeURIComponent(t.track)}` : "/challenge", label: t.label, active: t.track === track.track }))}
        />
      )}

      {cur ? (
        <section aria-label="本周挑战" className="rounded-card border border-pine/25 bg-[color-mix(in_oklab,var(--pine)_6%,var(--surface))] p-5 sm:p-6">
          <p className="text-meta font-semibold tracking-wide text-pine">
            本周 · {cur.label} · {track.label}
          </p>
          <p className="mt-1 text-sm text-ink-3 tabular">
            {cur.week} 至 {weekEnd(cur.week)} · {CHALLENGE_SIZE} 道 · {CHALLENGE_MINUTES} 分钟
          </p>
          {cur.status === "open" && (
            <div className="mt-5">
              <StartChallengeButton week={cur.week} track={track.track} label="开始挑战" />
              <p className="mt-3 text-xs text-ink-3">开始后计时，中途离开也会继续计时，时间到会自动交卷。题目会加入你的题库，之后照常复习。</p>
            </div>
          )}
          {cur.status === "active" && cur.examId && (
            <Link href={`/exams/${cur.examId}`} className={`${buttonClass("primary", "lg")} mt-5`}>
              继续作答
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          )}
          {cur.status === "done" && result && (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                <p>
                  <span className="font-display tabular text-4xl font-medium" data-testid="challenge-score">
                    {result.correct}
                  </span>
                  <span className="text-lg text-ink-3"> / {result.total}</span>
                </p>
                <p className="text-sm text-ink-3 tabular">用时 {clock(result.elapsedMs)}</p>
                {result.marks && <Squares marks={result.marks} />}
              </div>
              {page.self && <SelfCompare self={page.self} />}
              <History history={page.history} week={cur.week} />
              <p className="text-sm text-ink-3" data-testid="challenge-ahead">
                {othersLine(result)}
              </p>
              <div className="flex flex-wrap gap-2">
                {share && <ShareChallengeButton text={share} />}
                {cur.examId && (
                  <Link href={`/exams/${cur.examId}`} className={buttonClass("secondary")}>
                    查看解析
                  </Link>
                )}
              </div>
              <p className="text-xs text-ink-3">分享时只有对错方块、分数和用时，不会带上题目。</p>
            </div>
          )}
        </section>
      ) : (
        <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-sm text-ink-3">这个方向本周的题不够 {CHALLENGE_SIZE} 道，换个方向试试。</p>
      )}

      {page.past.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-1 font-semibold">往期</h2>
          <p className="mb-3 text-sm text-ink-3">错过的周可以补做，补做的成绩不参与比较。</p>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {page.past.map((w) => (
              <PastRow key={w.week} w={w} track={track.track} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function PastRow({ w, track }: { w: ChallengeWeek; track: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
      <span className="font-medium">{w.label}</span>
      {w.status === "done" && w.result ? (
        <span className="flex items-center gap-3 text-ink-3 tabular">
          {w.result.marks && <Squares marks={w.result.marks} />}
          {w.result.correct} / {w.result.total} · {clock(w.result.elapsedMs)}
          {!w.result.counted && " · 补做"}
          {w.examId && (
            <Link href={`/exams/${w.examId}`} className="text-pine hover:underline">
              解析
            </Link>
          )}
        </span>
      ) : w.status === "active" && w.examId ? (
        <Link href={`/exams/${w.examId}`} className={buttonClass("secondary", "sm")}>
          继续作答
        </Link>
      ) : (
        <StartChallengeButton week={w.week} track={track} label="补做" primary={false} />
      )}
    </li>
  );
}
