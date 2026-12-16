/**
 * FSRS-4.5 memory model (Free Spaced Repetition Scheduler, open-spaced-repetition project),
 * adapted to three self-ratings: again = 1, hard = 2, good = 3 (there is no "easy").
 *
 *   R(t, S) = (1 + F·t/S)^C      retrievability after t days with stability S (F = 19/81, C = −0.5)
 *   I(S, r) = S/F · (r^(1/C) − 1) interval that brings R down to the desired retention r
 *
 * Pure functions only; the weights are the published FSRS-4.5 defaults unless the user has
 * calibrated personal weights from their own review history (see optimizer.ts).
 */
export const FSRS_DEFAULT_WEIGHTS = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587,
  0.2272, 2.8755,
] as const;

/** Parameter bounds used when validating and optimizing weights. */
export const FSRS_BOUNDS: readonly (readonly [number, number])[] = [
  [0.1, 100],
  [0.1, 100],
  [0.1, 100],
  [0.1, 100],
  [1, 10],
  [0.1, 5],
  [0.1, 5],
  [0, 0.8],
  [0, 6],
  [0, 0.8],
  [0.01, 5],
  [0.2, 6],
  [0.01, 0.4],
  [0.01, 0.9],
  [0.01, 4],
  [0, 1],
  [1, 6],
];

const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY_MS = 86400_000;

export type Grade = 1 | 2 | 3;
export type Memory = { stability: number; difficulty: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function retrievability(elapsedDays: number, stability: number): number {
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

export function intervalDays(stability: number, retention: number): number {
  return (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

function initDifficulty(w: readonly number[], g: Grade) {
  return clamp(w[4] - (g - 3) * w[5], 1, 10);
}

export function initMemory(w: readonly number[], g: Grade): Memory {
  return { stability: Math.max(0.1, w[g - 1]), difficulty: initDifficulty(w, g) };
}

/** Memory after a review with grade `g`, `elapsedDays` after the previous one. */
export function nextMemory(w: readonly number[], m: Memory, g: Grade, elapsedDays: number): Memory {
  const r = retrievability(elapsedDays, m.stability);
  const difficulty = clamp(w[7] * initDifficulty(w, 3) + (1 - w[7]) * (m.difficulty - w[6] * (g - 3)), 1, 10);
  let stability: number;
  if (g === 1) {
    stability = w[11] * Math.pow(m.difficulty, -w[12]) * (Math.pow(m.stability + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
    stability = Math.min(stability, m.stability);
  } else {
    const hardPenalty = g === 2 ? w[15] : 1;
    stability =
      m.stability *
      (1 + Math.exp(w[8]) * (11 - m.difficulty) * Math.pow(m.stability, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hardPenalty);
  }
  return { stability: clamp(stability, 0.1, 36500), difficulty };
}

export const elapsedDaysBetween = (from: Date, to: Date) => Math.max(0, (to.getTime() - from.getTime()) / DAY_MS);

export function validWeights(w: unknown): w is number[] {
  return (
    Array.isArray(w) &&
    w.length === FSRS_DEFAULT_WEIGHTS.length &&
    w.every((v, i) => typeof v === "number" && Number.isFinite(v) && v >= FSRS_BOUNDS[i][0] && v <= FSRS_BOUNDS[i][1])
  );
}
