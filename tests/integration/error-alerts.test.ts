import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import type { Message } from "@/lib/mail";
import { ALERT_COOLDOWN_MS, alertStatus, checkErrorBurst } from "@/features/admin/error-alerts";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const MAIL_ENV = { SMTP_URL: "smtp://localhost:1", MAIL_FROM: "知拾 <noreply@test.local>", APP_URL: "https://zl.test", ERROR_ALERT_THRESHOLD: "" };
const saved: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const [k, v] of Object.entries(MAIL_ENV)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
});
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});
beforeEach(async () => {
  process.env.ERROR_ALERT_THRESHOLD = "";
  await withAdmin((tx) => tx`DELETE FROM server_errors`);
});

/** `n` server errors with this message, `agoMs` before now. */
async function errors(n: number, message = "TypeError: boom", agoMs = 60_000, kind: "server" | "csp" = "server") {
  const at = new Date(Date.now() - agoMs);
  for (let i = 0; i < n; i++) {
    await withAdmin((tx) => tx`INSERT INTO server_errors (id, kind, message, occurred_at) VALUES (${randomUUID()}, ${kind}, ${message}, ${at})`);
  }
}
async function admin(label = "admin") {
  const id = await createUser(label);
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return (await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${id}`))[0].email;
}
const lastAlert = async () => (await alertStatus()).lastAt;
function inbox() {
  const sent: Message[] = [];
  return { sent, send: async (m: Message) => void sent.push(m) };
}

describe("emailing administrators when server errors pile up", () => {
  it("sends one summary to each enabled administrator once the threshold is reached", async () => {
    const a = await admin("a");
    const b = await admin("b");
    const off = await createUser("off");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${off})`);
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${off}`);
    const ghost = await createUser("ghost");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${ghost})`);
    await withAdmin((tx) => tx`UPDATE users SET email = '1+ghost@users.noreply.github.com' WHERE id = ${ghost}`);

    await errors(6, "TypeError: boom");
    await errors(3, "Error: db down");
    await errors(20, "blocked script", 60_000, "csp");
    const box = inbox();
    // Nine server errors (CSP reports do not count): below the default threshold of ten.
    expect(await checkErrorBurst(box)).toBeNull();
    expect(await lastAlert()).toBeNull();

    await errors(1, "Error: db down");
    expect(await checkErrorBurst(box)).toEqual({ errors: 10, sent: 2, recipients: 2 });
    expect(box.sent.map((m) => m.to).sort()).toEqual([a, b].sort());
    const [m] = box.sent;
    expect(m.subject).toMatch(/出现 10 个服务器错误/);
    expect(m.text).toContain("6 次 · TypeError: boom");
    expect(m.text).toContain("4 次 · Error: db down");
    expect(m.text).not.toContain("blocked script");
    expect(m.text).toContain("https://zl.test/admin/errors?kind=server");
    expect(await lastAlert()).not.toBeNull();
  });

  it("sends at most one an hour, counting only the last 15 minutes", async () => {
    await admin();
    await errors(10);
    const box = inbox();
    expect((await checkErrorBurst(box))?.sent).toBe(1);
    await errors(30);
    expect(await checkErrorBurst(box)).toBeNull();
    expect(box.sent).toHaveLength(1);

    // An hour later, errors from before the last message (outside the window) do not count.
    const previous = new Date(Date.now() - ALERT_COOLDOWN_MS - 60_000);
    await withAdmin((tx) => tx`UPDATE system_settings SET error_alert_at = ${previous} WHERE id = 1`);
    await withAdmin((tx) => tx`DELETE FROM server_errors`);
    await errors(10, "old", ALERT_COOLDOWN_MS + 120_000);
    expect(await checkErrorBurst(box)).toBeNull();
    // Errors older than the 15-minute window do not count either.
    await errors(10, "stale", 20 * 60_000);
    expect(await checkErrorBurst(box)).toBeNull();
    await errors(10, "new");
    expect((await checkErrorBurst(box))?.errors).toBe(10);
    expect(box.sent.at(-1)!.text).toContain("10 次 · new");
  });

  it("goes out once when several processes check at the same moment", async () => {
    await admin();
    await errors(12);
    const box = inbox();
    const results = await Promise.all([checkErrorBurst(box), checkErrorBurst(box), checkErrorBurst(box)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(box.sent).toHaveLength(1);
  });

  it("tries again at the next check when no message could be sent", async () => {
    await admin();
    await errors(10);
    const failing = async () => {
      throw new Error("smtp down");
    };
    expect(await checkErrorBurst({ send: failing })).toEqual({ errors: 10, sent: 0, recipients: 1 });
    expect(await lastAlert()).toBeNull();
    const box = inbox();
    expect((await checkErrorBurst(box))?.sent).toBe(1);
  });

  it("follows ERROR_ALERT_THRESHOLD, is off at 0, and needs the mail service", async () => {
    await admin();
    await errors(3);
    process.env.ERROR_ALERT_THRESHOLD = "3";
    expect((await alertStatus()).threshold).toBe(3);
    process.env.ERROR_ALERT_THRESHOLD = "0";
    expect(await checkErrorBurst(inbox())).toBeNull();
    expect((await alertStatus()).enabled).toBe(false);

    process.env.ERROR_ALERT_THRESHOLD = "3";
    const url = process.env.SMTP_URL;
    delete process.env.SMTP_URL;
    try {
      expect(await checkErrorBurst(inbox())).toBeNull();
      expect(await alertStatus()).toMatchObject({ enabled: false, mail: false });
    } finally {
      process.env.SMTP_URL = url;
    }
    const box = inbox();
    expect((await checkErrorBurst(box))?.errors).toBe(3);
  });
});
