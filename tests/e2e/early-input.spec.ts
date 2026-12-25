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
  await page.getByLabel("一句话总结").fill("也是先写的");
  await title.press("End");
  await title.press("ArrowLeft");
  release();
  // The counter comes from the form's state.
  await expect(page.getByText("8 / 200")).toBeVisible();
  // The cursor stays where it was.
  await page.keyboard.type("大");
  await expect(title).toHaveValue("网慢时先写的标大题");
  await expect(page.getByLabel("一句话总结")).toHaveValue("也是先写的");
  await page.locator("#bodyMd").fill("正文");
  await expect(title).toHaveValue("网慢时先写的标大题");
  await expect(page.getByLabel("一句话总结")).toHaveValue("也是先写的");
  await page.getByRole("button", { name: "保存知识点" }).click();
  await expect(page.getByRole("heading", { name: "网慢时先写的标大题" })).toBeVisible();
  await expect(page.getByText("也是先写的").first()).toBeVisible();
});

test("a second field typed into at the moment React takes over keeps both", async ({ page }) => {
  await login(page, await createAccount("early-two"));
  const release = await openSlowly(page, "/knowledge/new");
  await page.locator("#title").fill("标题先写");
  // The very first moment React knows the form: before any timer has run, the next field is typed in.
  await page.evaluate(() => {
    const el = document.querySelector<HTMLTextAreaElement>("#summary")!;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    const look = () => {
      if (!Object.keys(el).some((k) => k.startsWith("__reactProps$"))) return void setTimeout(look, 0);
      set.call(el, "总结后写");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    look();
  });
  release();
  await expect(page.getByText("4 / 200")).toBeVisible();
  await expect(page.getByText("4 / 300")).toBeVisible();
  await expect(page.locator("#title")).toHaveValue("标题先写");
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

test("the cursor starts in the title, and stays in a field chosen while the page loads", async ({ page }) => {
  await login(page, await createAccount("early-focus"));
  for (const [path, other] of [["/questions/new", "#prompt"], ["/knowledge/new", "#summary"]]) {
    let release = await openSlowly(page, path);
    await page.locator(other).waitFor();
    release();
    await expect(page.locator("#title")).toBeFocused();
    await page.unrouteAll({ behavior: "ignoreErrors" });

    release = await openSlowly(page, path);
    // Streamed in hidden at first, where it takes no focus.
    await page.locator(other).waitFor();
    await page.locator(other).focus();
    await expect(page.locator(other)).toBeFocused();
    release();
    // Safari's engine used to go back to the title when React took over the page.
    await expect.poll(() => page.locator("#title").evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
    await page.waitForTimeout(800);
    await expect(page.locator(other)).toBeFocused();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});
