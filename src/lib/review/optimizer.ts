/**
 * Personal FSRS calibration: fits the 17 FSRS-4.5 weights to the user's own rating history by
 * minimizing the log loss of recall predictions (a review counts as recalled unless rated
 * "again"). Items are split 80/20; the reported before/after losses are on the held-out 20 %, and
 * the personal weights are only offered when they predict the held-out reviews better.
 * Pure and deterministic (no randomness; the split is by item id hash).
 */
import { FSRS_BOUNDS, FSRS_DEFAULT_WEIGHTS, initMemory, nextMemory, retrievability, type Grade, type Memory } from "./fsrs";
import type { Rating } from "./scheduler";

export type ReviewEvent = { itemId: string; rating: Rating; at: Date };
type Step = { grade: Grade; elapsed: number };

const GRADE: Record<Rating, Grade> = { again: 1, hard: 2, good: 3 };
/** Reviews closer than this to the previous one (same sitting) are not prediction targets. */
const SAME_DAY = 0.5;
export const MIN_PREDICTIONS = 150;

export function buildSequences(events: readonly ReviewEvent[]): Map<string, Step[]> {
  const byItem = new Map<string, ReviewEvent[]>();
  for (const e of events) byItem.set(e.itemId, [...(byItem.get(e.itemId) ?? []), e]);
  const out = new Map<string, Step[]>();
  for (const [id, list] of byItem) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime());
    const steps: Step[] = [];
    let last: Date | null = null;
    for (const e of list) {
      const elapsed = last ? (e.at.getTime() - last.getTime()) / 86400_000 : 0;
      if (last && elapsed < SAME_DAY) continue;
      steps.push({ grade: GRADE[e.rating], elapsed });
      last = e.at;
    }
    out.set(id, steps);
  }
  return out;
}

function lossOf(w: readonly number[], seqs: readonly Step[][]): { loss: number; n: number } {
  let total = 0;
  let n = 0;
  for (const steps of seqs) {
    let m: Memory | null = null;
    for (const s of steps) {
      if (m) {
        const r = Math.min(1 - 1e-6, Math.max(1e-6, retrievability(s.elapsed, m.stability)));
        total += s.grade > 1 ? -Math.log(r) : -Math.log(1 - r);
        n++;
        m = nextMemory(w, m, s.grade, s.elapsed);
      } else {
        m = initMemory(w, s.grade);
      }
    }
  }
  return { loss: n ? total / n : 0, n };
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export type CalibrationResult =
  | { ok: true; weights: number[]; reviews: number; items: number; lossBefore: number; lossAfter: number }
  | { ok: false; reason: "not_enough_data" | "no_improvement"; reviews: number; lossBefore?: number; lossAfter?: number };

export function calibrate(events: readonly ReviewEvent[], iterations = 120): CalibrationResult {
  const seqs = buildSequences(events);
  const train: Step[][] = [];
  const test: Step[][] = [];
  for (const [id, steps] of seqs) (hash(id) % 5 === 0 ? test : train).push(steps);
  const all = [...train, ...test];
  const reviews = lossOf(FSRS_DEFAULT_WEIGHTS, all).n;
  if (reviews < MIN_PREDICTIONS || lossOf(FSRS_DEFAULT_WEIGHTS, test).n < 20) return { ok: false, reason: "not_enough_data", reviews };

  // Optimize in [0, 1]-normalized space with Adam and central-difference gradients,
  // regularized towards the defaults so sparse histories cannot drift far.
  const lo = FSRS_BOUNDS.map((b) => b[0]);
  const span = FSRS_BOUNDS.map((b) => b[1] - b[0]);
  const toW = (u: number[]) => u.map((v, i) => lo[i] + v * span[i]);
  const u0 = FSRS_DEFAULT_WEIGHTS.map((v, i) => (v - lo[i]) / span[i]);
  const objective = (u: number[]) => lossOf(toW(u), train).loss + 0.02 * u.reduce((acc, v, i) => acc + (v - u0[i]) ** 2, 0);

  let u = [...u0];
  const m = u.map(() => 0);
  const v = u.map(() => 0);
  const lr = 0.01;
  const h = 1e-4;
  for (let t = 1; t <= iterations; t++) {
    const grad = u.map((_, i) => {
      const up = [...u];
      const down = [...u];
      up[i] = Math.min(1, u[i] + h);
      down[i] = Math.max(0, u[i] - h);
      return (objective(up) - objective(down)) / (up[i] - down[i] || h);
    });
    u = u.map((ui, i) => {
      m[i] = 0.9 * m[i] + 0.1 * grad[i];
      v[i] = 0.999 * v[i] + 0.001 * grad[i] ** 2;
      const step = (lr * (m[i] / (1 - 0.9 ** t))) / (Math.sqrt(v[i] / (1 - 0.999 ** t)) + 1e-8);
      return Math.min(1, Math.max(0, ui - step));
    });
  }
  const weights = toW(u).map((x) => Number(x.toFixed(4)));
  const lossBefore = lossOf(FSRS_DEFAULT_WEIGHTS, test).loss;
  const lossAfter = lossOf(weights, test).loss;
  if (!(lossAfter < lossBefore)) return { ok: false, reason: "no_improvement", reviews, lossBefore, lossAfter };
  return { ok: true, weights, reviews, items: seqs.size, lossBefore, lossAfter };
}
