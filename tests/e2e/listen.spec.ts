import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready } from "./fixtures";

/** The test browsers have no voices: this one "reads" a sentence in 30 ms and keeps what it was given. */
async function fakeVoice(page: Page, { silent = false } = {}) {
  await page.addInitScript((silent) => {
    const said: { text: string; lang: string; rate: number }[] = [];
    class Utterance {
      lang = ""; rate = 1; voice = null;
      onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void;
      constructor(public text: string) {}
    }
    let timer: number | undefined;
    const synth = {
      speaking: false, pending: false,
      getVoices: () => [{ voiceURI: "zh", name: "小拾", lang: "zh-CN" }, { voiceURI: "en", name: "Pip", lang: "en-US" }],
      addEventListener() {}, removeEventListener() {},
      speak(u: Utterance) {
        said.push({ text: u.text, lang: u.lang, rate: u.rate });
        if (silent) return void setTimeout(() => u.onerror?.({ error: "synthesis-failed" }), 10);
        synth.speaking = true;
        u.onstart?.();
        timer = window.setTimeout(() => { synth.speaking = false; u.onend?.(); }, (window as never as { slow?: number }).slow ?? 30);
      },
      cancel() { clearTimeout(timer); synth.speaking = false; },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utterance, configurable: true });
    (window as never as { said: unknown }).said = said;
  }, silent);
}
const said = (page: Page) => page.evaluate(() => (window as never as { said: { text: string }[] }).said.map((s) => s.text));

async function questions(email: string) {
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const [q] = await withAdmin(async (tx) => {
    const rows = await tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,prompt,options,answer_key,key_points_md,answer_md,starred_at)
      VALUES(${owner},'single','哪个是**后进先出**？',${tx.json([{ id: "a", md: "队列" }, { id: "b", md: "栈" }])},${tx.json({ correct: "b" })},'- 栈后进先出','完整的解析。',${tx.now}) RETURNING id`;
    await tx`INSERT INTO questions(owner_id,type,prompt,key_points_md,answer_md,starred_at,updated_at) VALUES(${owner},'essay','什么是闭包？','','函数和它的词法环境。',${tx.now},'2020-01-01T00:00:00.000Z')`;
    await tx`INSERT INTO questions(owner_id,type,title,prompt,answer_md,starred_at) VALUES(${owner},'coding','求和','写一个程序。','无',${tx.now})`;
    return rows;
  }, owner);
  return q.id;
}

test("read aloud: question and answer on the question page and in practice", async ({ page }) => {
  await fakeVoice(page);
  const email = await createAccount("speak");
  const id = await questions(email);
  await login(page, email);
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "朗读题目" }).click();
  await expect.poll(() => said(page)).toEqual(["哪个是后进先出？", "A，队列", "B，栈"]);
  await expect(page.getByRole("button", { name: "朗读题目" })).toBeVisible();
  // Pressing again stops it.
  await page.evaluate(() => Object.assign(window, { slow: 60_000 }));
  await page.getByRole("button", { name: "朗读题目" }).click();
  await page.getByRole("button", { name: "停止朗读" }).click();
  await expect(page.getByRole("button", { name: "朗读题目" })).toBeVisible();
  expect(await said(page)).toHaveLength(4);

  await page.getByRole("button", { name: "练这道题" }).click();
  await page.waitForURL(/\/practice\//);
  await ready(page);
  await page.getByRole("radio", { name: /栈/ }).click();
  await page.getByRole("button", { name: "朗读答案" }).click();
  await expect.poll(async () => (await said(page)).at(-1)).toMatch(/^正确答案：[AB]$/);
});

test("listen: question, time to think, answer, next one; pause, settings and an empty list", async ({ page }) => {
  await fakeVoice(page);
  const email = await createAccount("listen");
  await questions(email);
  await login(page, email);
  await go(page, "/listen");
  await expect(page.getByText("现在没有到期的题")).toBeVisible();
  await page.getByRole("link", { name: "收藏" }).click();
  await ready(page);
  // The coding question is not among them.
  await expect(page.getByText("1 / 2")).toBeVisible();
  await page.getByRole("radiogroup", { name: "思考时间（秒）" }).getByRole("radio", { name: "3", exact: true }).click();
  await page.getByRole("radiogroup", { name: "语速（倍）" }).getByRole("radio", { name: "1.5" }).click();
  await page.getByRole("button", { name: "开始听" }).click();
  await expect(page.getByText("秒后读答案")).toBeVisible();
  await expect(page.getByText("栈后进先出")).toHaveCount(0);
  // Paused, the countdown stands still.
  await page.getByRole("button", { name: "暂停" }).click();
  await expect(page.getByText("已暂停")).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(page.getByText("秒后读答案")).toBeVisible();
  await page.getByRole("button", { name: "继续" }).click();
  await expect(page.getByText("栈后进先出")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("2 / 2")).toBeVisible();
  await page.getByRole("button", { name: "现在就听答案" }).click();
  await expect(page.getByText("听完了")).toBeVisible();
  const list = await page.evaluate(() => (window as never as { said: { text: string; rate: number }[] }).said);
  expect(list.map((s) => s.text)).toEqual(["哪个是后进先出？", "A，队列", "B，栈", "正确答案：B", "栈后进先出", "什么是闭包？", "函数和它的词法环境。"]);
  expect(list.every((s) => s.rate === 1.5)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);

  // The settings of this device: the speed chosen here, and the voices.
  await go(page, "/manage/settings/appearance");
  await ready(page);
  await expect(page.getByRole("radiogroup", { name: "朗读语速" }).getByRole("radio", { name: "1.5×" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "试听" }).click();
  await expect.poll(() => said(page)).toHaveLength(2);
});

test("listen: says so when the device has no voice", async ({ page }) => {
  await fakeVoice(page, { silent: true });
  const email = await createAccount("listen-silent");
  await questions(email);
  await login(page, email);
  await go(page, "/listen?from=all");
  await ready(page);
  await page.getByRole("button", { name: "开始听" }).click();
  await expect(page.getByText("这台设备没有可用的朗读声音")).toBeVisible();
  await expect(page.getByRole("button", { name: "继续" })).toBeVisible();
});
