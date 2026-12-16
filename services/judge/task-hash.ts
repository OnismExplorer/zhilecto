import { createHash } from "node:crypto";
import type { Catalog } from "./contracts";

export function taskHash(problem: Catalog[string]): string {
  return createHash("sha256").update(JSON.stringify({
    languages: Object.entries(problem.languages).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
    comparison: problem.comparison, cpuSeconds: problem.cpuSeconds,
    wallSeconds: problem.wallSeconds, memoryKb: problem.memoryKb, cases: problem.cases,
  })).digest("hex");
}
