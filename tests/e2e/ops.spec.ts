import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

/** Must match CRON_SECRET in playwright.config.ts. */
const E2E_CRON_SECRET = "e2e-cron-secret-0123456789";

/** Console messages about blocked content while `run` navigates. */
async function cspViolations(page: Page, run: () => Promise<void>) {
  const seen: string[] = [];
  const listener = (m: { text(): string }) => {
    if (/Content Security Policy/i.test(m.text())) seen.push(m.text());
  };
  page.on("console", listener);
  await run();
  page.off("console", listener);
  return seen;
}

test("pages carry a per-request nonce policy and still work; the health check answers", async ({ page }) => {
  const first = await page.request.get("/login");
  const second = await page.request.get("/login");
  const policy = first.headers()["content-security-policy"];
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("object-src 'none'");
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  expect(nonce).toBeTruthy();
  expect(second.headers()["content-security-policy"]).not.toContain(nonce!);
  // Every script Next.js writes into the page carries the request's nonce.
  const html = await first.text();
  const scripts = html.match(/<script\b[^>]*>/g) ?? [];
  expect(scripts.length).toBeGreaterThan(0);
  for (const tag of scripts) expect(tag).toContain(`nonce="${nonce}"`);
  // Plain HTTP here: no HSTS, no upgrade (a private-network deployment keeps working).
  expect(first.headers()["strict-transport-security"]).toBeUndefined();
  expect(policy).not.toContain("upgrade-insecure-requests");
  // Static files and API routes are outside the page policy (the code runners evaluate code in their own worker).
  expect((await page.request.get("/runners/js-runner.js")).headers()["content-security-policy"]).toBeUndefined();

  // Unknown public links are real 404s (not a streamed page that says "not found" with a 200).
  expect((await page.request.get("/c/aaaaaaaaaaaaaaaaaaaaaaaa")).status()).toBe(404);
  expect((await page.request.get("/s/aaaaaaaaaaaaaaaaaaaaaaaa")).status()).toBe(404);

  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  expect(health.headers()["cache-control"]).toContain("no-store");

  // Signed in, the busiest pages hydrate with nothing blocked: the graph (a worker), the code
  // editor, settings, the console.
  const email = await createAccount("csp-pages", { admin: true });
  const blocked = await cspViolations(page, async () => {
    await login(page, email);
    for (const path of ["/today", "/questions", "/knowledge", "/graph", "/exams/new", "/manage/settings/appearance", "/me", "/admin", "/admin/errors"]) {
      await go(page, path);
      await ready(page);
    }
  });
  expect(blocked).toEqual([]);
});

test("a server error is logged under the number the error page shows", async ({ page }) => {
  test.skip(process.env.E2E_DRIVER !== "sqlite", "needs a value PostgreSQL would refuse to store");
  const email = await createAccount("error-log", { admin: true });
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const id = randomUUID();
  // A question whose stored options are not JSON: reading it fails on the server.
  await withAdmin(
    (tx) => tx`INSERT INTO questions (id, owner_id, type, prompt, answer_md, options) VALUES (${id}, ${owner}, 'single', '坏掉的题', '答案', '{broken')`,
    owner,
  );
  await login(page, email);
  await go(page, `/questions/${id}`);
  const shown = page.getByText(/错误编号 \S+/);
  await expect(shown).toBeVisible();
  const digest = (await shown.textContent())!.replace("错误编号", "").trim();

  await go(page, `/admin/errors?q=${encodeURIComponent(digest)}`);
  const entry = page.locator("li").filter({ hasText: `错误编号 ${digest}` });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("服务器错误");
  await expect(entry).toContainText(`/questions/${id}`);
  await entry.getByRole("button").first().click();
  await expect(entry.locator("pre")).toContainText("SyntaxError");
  await withAdmin((tx) => tx`DELETE FROM questions WHERE id = ${id}`, owner);
});

test("browser reports land in the error log without their query strings; administrators clear it", async ({ page }) => {
  const email = await createAccount("csp-log", { admin: true });
  const report = await page.request.post("/api/csp-report", {
    headers: { "content-type": "application/csp-report" },
    data: JSON.stringify({
      "csp-report": {
        "document-uri": "http://localhost:3100/password/reset?token=SECRET-TOKEN-VALUE",
        "effective-directive": "script-src-elem",
        "blocked-uri": "https://evil.example/x.js?k=SECRET-TOKEN-VALUE",
        disposition: "enforce",
      },
    }),
  });
  expect(report.status()).toBe(204);
  expect((await page.request.post("/api/csp-report", { headers: { "content-type": "text/plain" }, data: "x" })).status()).toBe(415);

  await login(page, email);
  await go(page, "/admin/errors?kind=csp");
  const entry = page.locator("li").filter({ hasText: "script-src-elem 拦截了 https://evil.example/x.js" });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("/password/reset");
  await entry.getByRole("button").first().click();
  await expect(entry.locator("pre")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("SECRET-TOKEN-VALUE");

  await ready(page);
  await page.getByRole("button", { name: "清空" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "清空" }).click();
  await expect(page.getByText(/已清空 \d+ 条记录/)).toBeVisible();
  await expect(page.getByText(/没有记录/)).toBeVisible();
  await go(page, "/admin/audit");
  await expect(page.getByText("清空错误日志").first()).toBeVisible();
});

test("a burst of server errors emails the administrators once, and the log says so", async ({ page }) => {
  const email = await createAccount("alerted", { admin: true });
  await withAdmin(async (tx) => {
    await tx`UPDATE system_settings SET error_alert_at = NULL WHERE id = 1`;
    for (let i = 0; i < 10; i++) {
      await tx`INSERT INTO server_errors (id, kind, message, occurred_at) VALUES (${randomUUID()}, 'server', ${`Error: e2e burst ${i % 2}`}, ${tx.now})`;
    }
  });
  const runScheduler = () => page.request.post("/api/cron/reminders", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect((await page.request.post("/api/cron/reminders")).status()).toBe(401);
  expect((await runScheduler()).status()).toBe(200);

  await expect
    .poll(async () => {
      const res = await fetch(`http://localhost:3199/__mail?to=${encodeURIComponent(email)}`);
      return res.ok ? ((await res.json()) as { subject: string; text: string }) : null;
    })
    .toMatchObject({ subject: expect.stringMatching(/个服务器错误$/), text: expect.stringContaining("次 · Error: e2e burst") });
  // Within the hour, more errors send nothing more.
  const again = await (await runScheduler()).json();
  expect(again.alert).toBeNull();

  await login(page, email);
  await go(page, "/admin/errors");
  await expect(page.getByTestId("error-alert-status")).toContainText("上次提醒：");
});
