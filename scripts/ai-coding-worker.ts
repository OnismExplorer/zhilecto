import { setTimeout as delay } from "node:timers/promises";
import { closeDb, withAdmin } from "../src/lib/db/core";
import { runNextSubmission } from "../src/features/ai-coding/worker";

const stop = new AbortController();
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());
async function main() {
  console.log("AI Coding worker ready; scanning accounts with owner-scoped transactions");
  do {
    const users = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE disabled_at IS NULL ORDER BY id`);
    let worked = false;
    for (const user of users) {
      if (stop.signal.aborted) break;
      worked = await runNextSubmission(user.id, { signal: stop.signal }) || worked;
    }
    if (process.argv.includes("--once")) break;
    if (!worked) await delay(1000, undefined, { signal: stop.signal });
  } while (!stop.signal.aborted);
}
main().catch(() => { if (!stop.signal.aborted) { console.error("AI Coding worker failed; check database, model and judge configuration"); process.exitCode = 1; } }).finally(() => closeDb());
