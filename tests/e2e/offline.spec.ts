import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importSampleCsv, login } from "./fixtures";

test("PWA offline pack: download, practise without network, sync once when back online", async ({ page, context }) => {
  const email = await createAccount("offline");
  await login(page, email);
  await importSampleCsv(page);

  await go(page, "/offline");
  await page.getByRole("button", { name: "下载到这台设备" }).click();
  await expect(page.getByText(/已下载「全部专题 · 到期与新题」，共 20 道/)).toBeVisible();
  // The service worker (registered on first visit) has cached the offline shell.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; i < 50 && !(await caches.match("/offline")); i++) await new Promise((r) => setTimeout(r, 100));
    return reg.active?.state;
  });

  await context.setOffline(true);
  await go(page, "/questions").catch(() => {}); // any page falls back to the offline shell
  await expect(page.getByRole("heading", { name: "离线题包" })).toBeVisible();
  await expect(page.getByText("离线", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "练习" }).click();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "查看要点" }).click();
    await page.getByRole("button", { name: /熟悉/ }).click();
  }
  await page.getByRole("button", { name: "退出练习" }).click();
  await expect(page.getByRole("heading", { name: "待同步 2 条" })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText("已同步 2 条自评")).toBeVisible({ timeout: 15_000 });
  // Row level security applies to the schema owner too, so read in the account's context.
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE owner_id = ${id} AND source = 'offline'`, id);
  expect(n).toBe(2);
});
