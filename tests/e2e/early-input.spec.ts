import { expect, test, type Page } from "@playwright/test";
import { createAccount, login } from "./fixtures";

// Otherwise the service worker answers for the scripts, unseen by page.route.
test.use({ serviceWorkers: "block" });

/** Opens a page whose scripts wait until released: what a slow connection shows. */
async function openSlowly(page: Page, url: string) {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/**/*.js", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(url, { waitUntil: "commit" });
  return release;
}

test("what is typed before the page's scripts arrive is kept and saved", async ({ page }) => {
  await login(page, await createAccount("early-input"));
  const release = await openSlowly(page, "/knowledge/new");
  const title = page.locator("#title");
  await title.waitFor(); // shown, not only sent
  await title.pressSequentially("网慢时先写的标题");
  await title.press("ArrowLeft");
  release();
  // The counter comes from the form's state.
  await expect(page.getByText("8 / 200")).toBeVisible();
  // The cursor stays where it was.
  await page.keyboard.type("大");
  await expect(title).toHaveValue("网慢时先写的标大题");
  await page.getByLabel("一句话总结").fill("后写的总结");
  await page.locator("#bodyMd").fill("正文");
  await expect(title).toHaveValue("网慢时先写的标大题");
  await page.getByRole("button", { name: "保存知识点" }).click();
  await expect(page.getByRole("heading", { name: "网慢时先写的标大题" })).toBeVisible();
});

test("a file chosen before the page's scripts arrive is read", async ({ page }) => {
  await login(page, await createAccount("early-file"));
  const release = await openSlowly(page, "/manage/import");
  await page.locator('main input[type="file"]').setInputFiles("fixtures/questions-types-sample.csv");
  release();
  await expect(page.getByText("8 行有效")).toBeVisible();
});

test("a form that was not touched while loading stays untouched", async ({ page }) => {
  await login(page, await createAccount("early-none"));
  const release = await openSlowly(page, "/questions/new");
  await page.locator("#prompt").waitFor();
  const inputs = page.evaluate(() => new Promise<number>((done) => {
    let n = 0;
    document.addEventListener("input", () => n++, true);
    setTimeout(() => done(n), 3000);
  }));
  release();
  expect(await inputs).toBe(0);
});
