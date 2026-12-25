import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready, userId } from "./fixtures";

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
  // The code runners evaluate code others may have written: a policy of their own, with nothing to load or connect to.
  const runner = await page.request.get("/runners/js-runner.js?v=1");
  expect(runner.headers()["content-security-policy"]).toBe("default-src 'none'; script-src 'unsafe-eval'");
  expect(runner.headers()["cache-control"]).toContain("immutable");
  expect((await page.request.get("/runners/js-runner.js")).headers()["cache-control"]).not.toContain("immutable");
  expect((await page.request.get("/runners/sql-runner.js")).headers()["content-security-policy"]).toContain("connect-src 'self'");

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

test("系统状态 follows the scheduler and backups; roles without it do not see it", async ({ page }) => {
  await login(page, await createAccount("sys-status", { admin: true }));
  expect((await page.request.post("/api/cron/reminders", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } })).status()).toBe(200);
  await withAdmin(async (tx) => {
    await tx`DELETE FROM system_jobs WHERE name = 'backup'`;
    await tx`INSERT INTO system_jobs (name, started_at, duration_ms, ok, ok_at, error, detail)
      VALUES ('backup', ${tx.now}, 1200, ${false}, ${new Date(tx.now.getTime() - 5 * 86400_000)}, '磁盘已满', ${tx.json({ file: "zhilecto-e2e.db.gz", size: 2048, kept: 3 })})`;
  });
  try {
    await go(page, "/admin");
    await page.getByRole("link", { name: /项系统状态需要处理/ }).click();
    await expect(page).toHaveURL(/\/admin\/system$/);
    await expect(page.getByText("最近一次数据库备份失败")).toBeVisible();
    const backup = page.getByRole("region", { name: "数据库备份" });
    await expect(backup).toContainText("磁盘已满");
    await expect(backup).toContainText("zhilecto-e2e.db.gz");
    await expect(page.getByRole("region", { name: "定时任务" }).getByRole("listitem").filter({ hasText: "清理回收站" })).toContainText("成功");
    await ready(page);
    await backup.getByLabel("没有新备份时发邮件提醒").click();
    await page.getByRole("option", { name: "超过 7 天" }).click();
    await expect(page.getByText("已更新提醒时间")).toBeVisible();
    await go(page, "/admin/audit");
    await expect(page.getByText("修改备份提醒").first()).toBeVisible();
  } finally {
    await withAdmin(async (tx) => {
      await tx`DELETE FROM system_jobs WHERE name = 'backup'`;
      await tx`UPDATE system_settings SET backup_alert_hours = 48 WHERE id = 1`;
    });
  }
});

test("AI usage is listed by account, and one account can have its own limits", async ({ page }) => {
  await login(page, await createAccount("ai-usage", { admin: true }));
  const learner = await createAccount("ai-learner");
  const id = await userId(learner);
  await withAdmin(async (tx) => {
    for (let i = 0; i < 3; i++) {
      await tx`INSERT INTO ai_usage (id, owner_id, kind, feature, model, shared, input_tokens, output_tokens, succeeded, created_at)
        VALUES (${randomUUID()}, ${id}, 'grade', 'grade', 'e2e-model', ${true}, 1000, 200, ${i > 0}, ${tx.now})`;
    }
  }, id);
  await go(page, "/admin/ai");
  await page.getByRole("link", { name: "用量与限额" }).click();
  await ready(page);
  // The heat map counts calls or tokens; its table lists the same days.
  const heat = page.getByRole("region", { name: "近半年每日用量" });
  await heat.getByText("以表格查看").click();
  // The whole site's calls of today, so those of other tests as well.
  await expect.poll(async () => Number(await heat.getByRole("row").nth(1).getByRole("cell").nth(1).textContent())).toBeGreaterThanOrEqual(3);
  await heat.getByRole("radio", { name: "Token" }).or(heat.getByRole("button", { name: "Token" })).first().click();
  await expect(heat).toContainText("半年 token");
  const row = page.getByRole("region", { name: "按用户" }).getByRole("listitem").filter({ hasText: learner });
  await expect(row).toContainText("3 次");
  await expect(row).toContainText("失败 1");
  await row.getByRole("button", { name: /设置限额/ }).click();
  const dialog = page.getByRole("dialog", { name: "单独设置 AI 限额" });
  await dialog.getByRole("switch", { name: /共享模型每天上限/ }).click();
  await dialog.getByRole("textbox", { name: /共享模型每天上限/ }).or(dialog.getByRole("spinbutton", { name: /共享模型每天上限/ })).fill("5");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(row).toContainText("单独限额：共享每天 5 次");
  await go(page, `/admin/users/${id}`);
  await expect(page.getByRole("region", { name: "AI 限额" })).toContainText("共享模型每天 5 次（单独设置）");
});
