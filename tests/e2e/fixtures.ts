import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { hashPassword } from "../../src/lib/auth/password";
import { withAdmin } from "../../src/lib/db/core";
import { applyE2eEnv } from "../support/e2e-env";

applyE2eEnv();
export const PASSWORD = "e2e-password-123";

/** Creates a fresh private account directly in the e2e database. */
export async function createAccount(label: string, options: { admin?: boolean; sharedModel?: boolean; /** Show the first-run guides (off for every other test). */ tours?: boolean } = {}) {
  const email = `${label}-${randomUUID().slice(0, 8)}@e2e.local`;
  const hash = await hashPassword(PASSWORD);
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`INSERT INTO users (email, password_hash) VALUES (${email}, ${hash}) RETURNING id`);
  await withAdmin((tx) => tx`INSERT INTO profiles (owner_id, tours_seen) VALUES (${u.id}, ${options.tours ? "" : "*"})`, u.id);
  if (options.admin) await withAdmin((tx) => tx`INSERT INTO system_administrators(user_id) VALUES(${u.id})`);
  if (options.sharedModel) await withAdmin((tx) => tx`INSERT INTO ai_access_requests(user_id,status,reason,updated_at) VALUES(${u.id},'approved','E2E fixture',${tx.now})`);
  return email;
}

/**
 * Records when React last committed (a minimal DevTools hook; production React reports commits
 * to it). Installed once per page, before its first navigation.
 */
const hooked = new WeakSet<Page>();
async function watchCommits(page: Page) {
  if (hooked.has(page)) return;
  hooked.add(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      isDisabled: false,
      renderers: new Map(),
      inject: () => 1,
      checkDCE: () => {},
      onScheduleFiberRoot: () => {},
      onCommitFiberRoot: () => (w.__zlLastCommit = performance.now()),
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
    };
  });
}

/**
 * Waits until the page has loaded and React has hydrated the main content: every control is in
 * React's committed tree and no commit happened for 300 ms. Input typed earlier is lost — in
 * WebKit the hydration render of a large page can run long after network idle, and controls
 * already carry fibers while that render is still in progress.
 */
export async function ready(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.waitForFunction(() => {
    type Fiber = { return: Fiber | null; alternate: Fiber | null; tag: number; stateNode: { current?: Fiber } | null };
    const committed = (f: Fiber | null) => {
      if (!f) return false;
      let top = f;
      while (top.return) top = top.return;
      return top.tag === 3 && top.stateNode?.current === top; // 3: HostRoot
    };
    const main = document.querySelector("main");
    if (!main) return false;
    const controls = [...main.querySelectorAll("input:not([type=hidden]), textarea, button")];
    const hydrated = controls.every((el) => {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      const fiber = key ? ((el as unknown as Record<string, Fiber>)[key] ?? null) : null;
      return committed(fiber) || committed(fiber?.alternate ?? null);
    });
    const last = (window as unknown as { __zlLastCommit?: number }).__zlLastCommit;
    // React takes no events from the start of a page transition until the browser runs its update.
    const moving = !!(document as unknown as { __reactViewTransition?: unknown }).__reactViewTransition;
    return hydrated && !moving && last !== undefined && performance.now() - last > 300;
  });
}

/**
 * Fills a controlled input and checks that React registered the value (its current props), typing
 * again if not: in WebKit the first input on a freshly hydrated large page is occasionally dropped
 * even after ready(); the next change is received normally.
 */
export async function fillControlled(target: Locator, value: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    // Refilling identical text is not a change; clear first so the next fill is one.
    if (attempt > 0) await target.fill("");
    await target.fill(value);
    const registered = await expect
      .poll(() => target.evaluate((el) => (Object.entries(el).find(([k]) => k.startsWith("__reactProps$"))?.[1] as { value?: unknown } | undefined)?.value ?? null), { timeout: 1500 })
      .toBe(value)
      .then(() => true, () => false);
    if (registered) return;
  }
  throw new Error(`React did not register the input "${value}"`);
}

/**
 * Replaces the code in a loaded editor. In WebKit an editor that has just appeared may still move
 * the selection when it gets the focus, so that the text is added to what is there.
 */
export async function fillCode(editor: Locator, code: string) {
  const text = (s: string) => s.replace(/\s+/g, "");
  await expect(async () => {
    await editor.fill(code);
    expect(text((await editor.locator(".cm-line").allTextContents()).join("\n"))).toBe(text(code));
  }).toPass({ timeout: 15_000 });
}

/**
 * page.goto that tolerates a late live-update refresh (pages re-render shortly after a save on
 * any device; WebKit and Firefox report that as interrupting the next navigation).
 */
export async function go(page: Page, url: string) {
  await watchCommits(page);
  return retryNavigation(() => page.goto(url));
}

/** page.reload with the same tolerance as {@link go}. */
export async function reload(page: Page) {
  return retryNavigation(() => page.reload());
}

async function retryNavigation<T>(navigate: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await navigate();
    } catch (err) {
      if (attempt >= 4 || !/interrupted by another navigation|NS_BINDING_ABORTED/.test(String(err))) throw err;
      // Several saves in a row each refresh the page once; let them pass.
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
}

export async function login(page: Page, email: string) {
  await go(page, "/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/today$/);
}

/** Chooses a file and waits for what the page shows about it. */
async function chooseFile(page: Page, file: string, shown: string) {
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText(shown)).toBeVisible({ timeout: 20_000 });
}

export async function importSampleCsv(page: Page) {
  await go(page, "/manage/import");
  await ready(page); // the file input works only after hydration
  await chooseFile(page, "fixtures/questions-sample.csv", "20 行有效");
  await page.getByRole("button", { name: "确认导入" }).click();
  await expect(page.getByText("新增 20 道")).toBeVisible();
}

/** Imports the 8 questions of the other types (single / multiple / judge / blank / coding). */
export async function importTypedCsv(page: Page) {
  await go(page, "/manage/import");
  await ready(page);
  await chooseFile(page, "fixtures/questions-types-sample.csv", "8 行有效");
  await page.getByRole("button", { name: "确认导入" }).click();
  await expect(page.getByText("新增 8 道")).toBeVisible();
}

/**
 * No sideways scroll at the configured width. Compared with the viewport Playwright set, not
 * window.innerWidth: on an emulated phone the layout viewport grows to fit content that is too
 * wide, so innerWidth would grow with it. Overflow that lasts under 3 s (an entrance animation)
 * is not counted. On failure, names the elements reaching furthest right.
 */
export async function noHorizontalOverflow(page: Page) {
  const width = page.viewportSize()!.width;
  const measure = () =>
    page.evaluate((w) => {
      const wide = [...document.querySelectorAll("body *")]
        .map((el) => ({ el, right: el.getBoundingClientRect().right, width: el.getBoundingClientRect().width }))
        .filter((x) => x.width > 0 && x.right > w + 1)
        .sort((a, b) => b.right - a.right)
        .slice(0, 6)
        .map(({ el, right }) => `<${el.tagName.toLowerCase()} class="${String(el.getAttribute("class") ?? "").slice(0, 80)}"> ${getComputedStyle(el).position}, right ${Math.round(right)}`);
      return { scroll: document.documentElement.scrollWidth, wide };
    }, width);
  let last = await measure();
  for (let i = 0; i < 10 && last.scroll > width; i++) {
    await page.waitForTimeout(300);
    last = await measure();
  }
  expect(last.scroll, `horizontal overflow on ${page.url()} at ${width}px: ${last.wide.join(" · ")}`).toBeLessThanOrEqual(width);
}

/** Deletes every login session of an account (simulates an expired session). */
export async function expireSessions(email: string) {
  await withAdmin((tx) => tx`DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE email = ${email})`);
}

/** Chooses an option of the app's Select (a listbox, not a native <select>) by its value. */
export async function selectValue(trigger: Locator, value: string) {
  await trigger.click();
  await trigger.page().locator(`[role="option"][data-value="${value}"]`).first().click();
}

/**
 * A full-page screenshot kept as a CI artifact (test-results/screens, uploaded on every run), so
 * new pages can be looked over at desktop and phone widths without running the suite locally.
 */
export async function snap(page: Page, name: string) {
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `test-results/screens/${name}-${width}.png`, fullPage: true, animations: "disabled" });
}

/** The id of an e2e account. */
export async function userId(email: string) {
  const [u] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`);
  return u.id;
}

/** Sets the account's 昵称 (shown to study-group teammates). */
export async function setDisplayName(email: string, name: string) {
  await withAdmin((tx) => tx`UPDATE users SET display_name = ${name} WHERE email = ${email}`);
}
