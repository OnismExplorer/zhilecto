import { expect, test } from "@playwright/test";
import { createAccount, go, login, ready } from "./fixtures";

test("turning on notifications without a service worker comes back with a reason instead of spinning", async ({ page }) => {
  // No registered worker, as under `npm run dev` (pwa.tsx registers none) or when registration failed;
  // the prompt answers "granted" so only the missing worker stands in the way.
  await page.addInitScript(() => {
    ServiceWorkerContainer.prototype.getRegistration = async () => undefined;
    Object.defineProperty(Notification, "permission", { get: () => "default" });
    Notification.requestPermission = async () => "granted";
  });
  await login(page, await createAccount("push-device"));
  await go(page, "/manage/settings");
  await ready(page);
  const enable = page.getByRole("button", { name: "在此设备接收通知" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await enable.click();
    // Development builds stop before asking; production ones find no worker. Either way it says why.
    // (The toast repeats the title; the note beside the button also says what to do.)
    const note = page.getByRole("status").filter({ hasText: /开发环境不能开启通知[\s\S]*npm run build|应用的后台服务还没有就绪[\s\S]*刷新页面后再试/ });
    await expect(note).toBeVisible({ timeout: 15_000 });
    await expect(enable).toBeEnabled();
    await expect(page.getByText("这台设备：未开启")).toBeVisible();
  }
});
