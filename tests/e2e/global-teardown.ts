import { closeDb, withAdmin } from "../../src/lib/db/core";
import { applyE2eEnv } from "../support/e2e-env";

/**
 * After the whole run: no page may have been blocked by the Content Security Policy. Browsers
 * report violations to /api/csp-report, which keeps them in the error log; any left there fail
 * the run (ops.spec clears the report it posts on purpose).
 */
export default async function globalTeardown() {
  applyE2eEnv();
  try {
    const rows = await withAdmin((tx) => tx<{ message: string; path: string | null }[]>`SELECT message, path FROM server_errors WHERE kind = 'csp'`);
    if (rows.length) {
      throw new Error(`Content Security Policy blocked content during the run:\n${rows.map((r) => `  ${r.path ?? "?"}: ${r.message}`).join("\n")}`);
    }
  } finally {
    await closeDb();
  }
}
