import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 维护模式 only holds if every way to write asks first. Server actions do it in authed(); an API
 * route, or an action that does not go through authed(), must do it itself or be listed here with
 * the reason why it may write.
 */
const OPEN: Record<string, string> = {
  "src/app/api/cron/reminders/route.ts": "decides itself which jobs run",
  "src/app/api/csp-report/route.ts": "only writes to the server's log",
  "src/app/api/import/webpage/route.ts": "reads a web page and saves nothing",
  "src/app/api/judge/[task]/route.ts": "calls guarded actions",
  "src/app/api/miniprogram/[operation]/route.ts": "signs in; everything else calls guarded actions and routes",
  "src/app/api/unsubscribe/route.ts": "a mail client does not try again",
  "src/features/engagement/unsubscribe-actions.ts": "leaving a mailing list always works",
  "src/features/auth/actions.ts": "signing in and account recovery stay possible; sign-up asks",
};

describe("maintenance guard", () => {
  it("covers every API route that changes something", () => {
    const routes = globSync("src/app/api/**/route.ts").filter((f) => /export async function (POST|PUT|PATCH|DELETE)\b/.test(readFileSync(f, "utf8")));
    expect(routes.length).toBeGreaterThan(8);
    expect(routes.filter((f) => !(f in OPEN) && !/await refuseWrite\(/.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("covers every server action", () => {
    const files = globSync("src/**/*.ts").filter((f) => /^["']use server["']/.test(readFileSync(f, "utf8")));
    const bare = files.filter((f) => {
      const source = readFileSync(f, "utf8");
      // A file's own helper that goes through authed() counts too.
      const helpers = source.split(/^(?=(?:async )?function |const )/m).filter((h) => /\bauthed\(/.test(h)).flatMap((h) => /^(?:(?:async )?function|const) (\w+)/.exec(h)?.[1] ?? []);
      const guarded = new RegExp(`\\b(${["authed", "adminAction", ...helpers].join("|")})\\(`);
      return !(f in OPEN) && source.split(/^export async function /m).slice(1).some((action) => !guarded.test(action));
    });
    expect(bare).toEqual([]);
  });
});
