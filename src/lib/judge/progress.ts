import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/** How far a judge run is: cases done of all it runs. `stage` "check": the question's own checker is deciding; "queue": waiting for a busy service. */
export type JudgeProgress = { done: number; total: number; stage?: "check" | "queue"; /** An exam: which coding answer of how many. */ answer?: number; answers?: number };
type Watcher = { report: (p: JudgeProgress) => void; signal?: AbortSignal };

/**
 * Who is waiting for the judge runs started inside `fn`, however deep: they are told how far each
 * run is, and may stop it. Actions stay plain functions (the mini program calls them without one).
 */
const watchers = new AsyncLocalStorage<Watcher>();
export const watchJudge = <T>(watcher: Watcher, fn: () => Promise<T>): Promise<T> => watchers.run(watcher, fn);
export const judgeWatcher = (): Watcher | undefined => watchers.getStore();
/** Adds something to every report made inside `fn` (which answer of an exam it is about). */
export function withJudgeDetail<T>(detail: Partial<JudgeProgress>, fn: () => Promise<T>): Promise<T> {
  const outer = watchers.getStore();
  return outer ? watchers.run({ ...outer, report: (p) => outer.report({ ...p, ...detail }) }, fn) : fn();
}
