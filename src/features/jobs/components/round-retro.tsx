"use client";

import { useState } from "react";
import { RetroForm } from "@/features/plans/components/retro-card";
import { reviewRoundAction } from "../actions";
import type { RoundReview } from "../service";

const OUTCOMES = [
  ["passed", "通过了"],
  ["failed", "没通过"],
  ["waiting", "等结果"],
] as const;

/** 面试复盘 of one round; the questions go into the library and the result onto the round. */
export function RoundRetroCard({ round }: { round: RoundReview }) {
  return (
    <RetroForm
      id={round.roundId}
      name={`${round.company} ${round.name}`}
      daysAgo={round.daysAgo}
      outcomes={OUTCOMES}
      onSave={(v) => reviewRoundAction(round.roundId, v)}
      skipLabel="这轮不复盘"
      skipped={`「${round.company} ${round.name}」不再提醒复盘，结果可以在求职进度里补上。`}
    />
  );
}

/** Today's cards: one that was saved here stays, with what it saved, until the page is left. */
export function RoundRetroCards({ rounds }: { rounds: RoundReview[] }) {
  const [shown, setShown] = useState(rounds);
  const added = rounds.filter((r) => !shown.some((s) => s.roundId === r.roundId));
  if (added.length) setShown([...shown, ...added]);
  return [...shown, ...added].map((r) => (
    <div key={r.roundId} className="mb-6">
      <RoundRetroCard round={r} />
    </div>
  ));
}
