import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { e2eEnv } from "../support/e2e-env";
import { createAccount, go, login, noHorizontalOverflow, ready, selectValue } from "./fixtures";

// The e2e site has no judge service: these tests start a second one (same build and database) next
// to a judge that adds two numbers, one case at a time, and waits at `hold` until it is let go.
const SITE = "http://localhost:3190", JUDGE_PORT = 3191;
const CASES = 6;
let hold = Promise.resolve(), release = () => {};
let judge: Server, site: ChildProcess;

function pause() {
  hold = new Promise((resolve) => (release = resolve));
}

async function startSite() {
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3190"], {
    env: { ...process.env, ...e2eEnv(), NODE_ENV: "production", COOKIE_SECURE: "false", APP_URL: SITE, JUDGE_PROVIDER: "http", JUDGE_URL: `http://localhost:${JUDGE_PORT}/run`, JUDGE_LOCAL_URL: "" } as NodeJS.ProcessEnv,
    stdio: "ignore",
  });
  await expect(async () => expect((await fetch(`${SITE}/icon.png`)).status).toBe(200)).toPass({ timeout: 30_000 });
}
const stopSite = () => new Promise<void>((resolve) => (site.exitCode !== null || site.signalCode ? resolve() : (site.once("exit", () => resolve()), site.kill("SIGKILL"))));

test.beforeAll(async () => {
  judge = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const { task } = JSON.parse(text) as { task: { cases: { stdin: string }[] } };
    // The last two cases wait.
    if (task.cases.length <= 2) await hold;
    const sum = String(task.cases[0].stdin.trim().split(" ").reduce((a, b) => a + Number(b), 0));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ results: [{ verdict: "OK", stdout: sum }] }));
  }).listen(JUDGE_PORT);
  await startSite();
});
test.afterAll(async () => {
  release();
  await stopSite();
  judge.closeAllConnections();
  judge.close();
});

/** Hands in an exam of one coding question; the judge stops before the last cases. Returns its address. */
async function handIn(page: Page, label: string) {
  const email = await createAccount(label);
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  await withAdmin(
    (tx) => tx`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','两数之和',${tx.json({ language: "cpp", starter: "", mode: "oi", samples: [{ stdin: "1 2\n", expected: "3\n" }] })},
        ${tx.json(Array.from({ length: CASES - 1 }, (_, i) => ({ stdin: `${i} ${i}\n`, expected: `${2 * i}\n` })))},'读取两个整数，输出它们的和。','a + b')`,
    owner,
  );
  await login(page, email);
  await go(page, `${SITE}/exams/new`);
  await ready(page);
  const coding = page.getByRole("button", { name: "编程题" });
  if ((await coding.getAttribute("aria-pressed")) !== "true") await coding.click();
  await page.getByRole("button", { name: /开始考试 · 1 道/ }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await selectValue(page.getByLabel("编程语言"), "cpp");
  await page.locator(".cm-content").fill("int main() {}");
  pause();
  await page.getByRole("button", { name: "交卷" }).first().click();
  await page.getByRole("dialog", { name: "确认交卷？" }).getByRole("button", { name: "交卷" }).click();
  // Handed in at once, while the judge is still at work.
  await expect(page.getByText("已经交卷了，可以关掉页面去做别的，判完会通知你。")).toBeVisible();
  return { owner, url: page.url() };
}

test("exam: handed in at once, the page follows the judge and fills in the result by itself", async ({ page }) => {
  await handIn(page, "exam-judge");
  await expect(page.getByText(`正在评测编程题 4 / ${CASES}…`)).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "判题进度" })).toHaveAttribute("aria-valuenow", "67");
  // No score, remark or self-rating before the result is there.
  await expect(page.getByText("判完出分")).toBeVisible();
  await expect(page.getByText(/得分 \d/)).toHaveCount(0);
  await expect(page.getByText(/对照参考答案，你的掌握程度/)).toHaveCount(0);
  await noHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);

  release();
  await expect(page.getByText(`判题：通过 · 通过 ${CASES} / ${CASES}`)).toBeVisible();
  // An answer that passes everything counts in full.
  await expect(page.getByText("得分 100 / 100")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "判题进度" })).toHaveCount(0);
  // Whoever watched is not notified.
  await go(page, `${SITE}/notifications`);
  await expect(page.getByText(/的编程题判完了/)).toHaveCount(0);
});

test("exam: whoever left is notified when the judge is done", async ({ page }) => {
  const { url } = await handIn(page, "exam-judge-away");
  await go(page, `${SITE}/exams`);
  await expect(page.getByText("编程题判题中")).toBeVisible();
  // Long enough for the result page to count as left.
  await page.waitForTimeout(13_000);
  release();
  await expect(async () => {
    await go(page, `${SITE}/notifications`);
    await expect(page.getByText(/的编程题判完了/)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText("1 道编程题答对 1 道，目前得分 100 / 100。")).toBeVisible();
  await page.getByText(/的编程题判完了/).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByText(`判题：通过 · 通过 ${CASES} / ${CASES}`)).toBeVisible();
});

test("exam: judging cut off by a restart is offered again", async ({ page }) => {
  const { owner, url } = await handIn(page, "exam-judge-cut");
  await stopSite();
  release();
  await startSite();
  // Its last sign of life was minutes ago.
  await withAdmin((tx) => tx`UPDATE exams SET judging = ${tx.json({ done: 4, total: CASES, answer: 1, answers: 1, at: new Date(Date.now() - 600_000).toISOString() })} WHERE owner_id = ${owner}`, owner);
  await go(page, url);
  await ready(page);
  await expect(page.getByText("判题中断了")).toBeVisible();
  // Rating it oneself is possible meanwhile.
  await expect(page.getByText(/对照参考答案，你的掌握程度/)).toBeVisible();
  await page.getByRole("button", { name: "重新判题" }).click();
  await expect(page.getByText(`判题：通过 · 通过 ${CASES} / ${CASES}`)).toBeVisible();
  await expect(page.getByText("判题中断了")).toHaveCount(0);
});
