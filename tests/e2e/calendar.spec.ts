import { expect, test } from "@playwright/test";
import { createAccount, go, importSampleCsv, login, noHorizontalOverflow, ready, selectValue } from "./fixtures";

test("calendar feed: address, what it shows, a new address and closing it", async ({ page, request }) => {
  const email = await createAccount("calendar");
  await login(page, email);
  await importSampleCsv(page);
  await go(page, "/manage/settings#calendar");
  await ready(page);
  const section = page.getByRole("region", { name: "日历订阅" });
  await section.getByRole("button", { name: "生成订阅地址" }).click();
  const field = section.getByLabel("订阅地址", { exact: true });
  await expect(field).toHaveValue(/\/api\/calendar\/[\w.-]+\.ics$/);
  const url = await field.inputValue();
  await expect(section.getByRole("link", { name: "添加到 Apple 日历" })).toHaveAttribute("href", url.replace(/^http:/, "webcal:"));
  await expect(section.getByRole("link", { name: "Google 日历" })).toHaveAttribute("href", `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(url.replace(/^http:/, "webcal:"))}`);
  await expect(section.getByText("只能在本机或局域网访问")).toBeVisible();

  // Read without signing in, as a calendar app does.
  const file = await request.get(url);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("text/calendar");
  expect(await file.text()).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);

  await selectValue(section.getByLabel("放在一天的什么时间"), "20:30");
  await section.getByRole("switch", { name: "让日历提醒我" }).click();
  await expect(section.getByRole("switch", { name: "让日历提醒我" })).toHaveAttribute("aria-checked", "true");
  await expect(async () => {
    await page.reload();
    await expect(section.getByRole("switch", { name: "让日历提醒我" })).toHaveAttribute("aria-checked", "true", { timeout: 2000 });
  }).toPass();
  await expect(section.getByLabel("放在一天的什么时间")).toContainText("20:30");
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await ready(page);

  await section.getByRole("button", { name: "换一个地址" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "换一个" }).click();
  await expect(field).not.toHaveValue(url);
  const next = await field.inputValue();
  expect((await request.get(url)).status()).toBe(404);
  expect((await request.get(next)).status()).toBe(200);
  await section.getByRole("button", { name: "关闭订阅" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "关闭订阅" }).click();
  await expect(section.getByRole("button", { name: "生成订阅地址" })).toBeVisible();
  expect((await request.get(next)).status()).toBe(404);
});
