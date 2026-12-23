import { expect, test } from "@playwright/test";
import { withAdmin, withUser } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, snap, userId } from "./fixtures";

const CRON = "e2e-cron-secret-0123456789";

test.afterEach(async () => {
  await withAdmin((tx) => tx`UPDATE system_settings SET maintenance = ${false}, maintenance_message = '', maintenance_at = NULL WHERE id = 1`);
});

test("maintenance: others can only read, exams wait, and everything goes on afterwards", async ({ page, browser }) => {
  const learner = await createAccount("maint-user");
  const uid = await userId(learner);
  const [examId, questionId] = await withUser(uid, async (tx) => {
    const [q] = await tx<{ id: string }[]>`INSERT INTO questions (owner_id, type, prompt, answer_md) VALUES (${uid}, 'judge', '维护时能看到的题', '解析') RETURNING id`;
    await tx`UPDATE questions SET answer_key = ${tx.json({ correct: true })} WHERE id = ${q.id}`;
    const now = Date.now();
    const [e] = await tx<{ id: string }[]>`INSERT INTO exams (owner_id, title, config, duration_seconds, status, started_at, deadline_at)
      VALUES (${uid}, '暂停的考试', ${tx.json({})}, 1800, 'active', ${new Date(now)}, ${new Date(now + 1800_000)}) RETURNING id`;
    await tx`INSERT INTO exam_items (owner_id, exam_id, question_id, position) VALUES (${uid}, ${e.id}, ${q.id}, 1)`;
    return [e.id, q.id];
  });

  // The learner on a phone: an exam under way.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
  const p = await phone.newPage();
  await login(p, learner);
  await go(p, `/exams/${examId}`);
  // Not ready(): the running countdown never leaves the page still.
  await expect(p.getByRole("timer")).toBeVisible();

  await login(page, await createAccount("maint-admin", { admin: true }));
  await go(page, "/admin/settings");
  await ready(page);
  await page.getByLabel("给用户的说明").fill("正在升级数据库，预计 22:30 恢复");
  await page.getByRole("button", { name: "开启维护模式" }).click();
  await page.getByRole("dialog", { name: "开启维护模式？" }).getByRole("button", { name: "开启" }).click();
  await expect(page.locator("[data-maintenance]")).toContainText("维护模式已开启：其他用户只能浏览");
  await snap(page, "maintenance-admin");

  // The open exam learns of it without a reload, and its clock stops.
  const banner = p.locator("[data-maintenance]");
  await expect(banner).toContainText("站点维护中");
  await expect(banner).toContainText("预计 22:30 恢复");
  const stopped = await p.getByRole("timer").textContent();
  await p.waitForTimeout(2500);
  expect(await p.getByRole("timer").textContent()).toBe(stopped);
  await p.getByRole("radio", { name: /正确|对/ }).first().click();
  await expect(p.getByText("计时已暂停，答案先存在本机")).toBeVisible();
  await snap(p, "maintenance-exam-phone");

  // Reading works everywhere; saving says why it does not.
  const q = await phone.newPage();
  await go(q, `/questions/${questionId}`);
  await expect(q.getByRole("main")).toContainText("维护时能看到的题");
  await noHorizontalOverflow(q);
  await snap(q, "maintenance-question-phone");
  await go(q, "/questions/new");
  await ready(q);
  await q.getByLabel("题干").first().fill("维护时写的题");
  await q.getByLabel("完整答案").first().fill("答案");
  await q.getByRole("button", { name: "保存题目" }).click();
  await expect(q.getByText("站点维护中，暂时只能浏览，不能保存修改。").first()).toBeVisible();
  expect(await withUser(uid, (tx) => tx`SELECT id FROM questions WHERE prompt = '维护时写的题'`)).toHaveLength(0);
  const upload = await q.request.post("/api/attachments", { multipart: { file: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  expect(upload.status()).toBe(503);
  expect(await upload.json()).toMatchObject({ code: "MAINTENANCE" });

  // Nobody is called back to the site meanwhile.
  const cron = await page.request.post("/api/cron/reminders", { headers: { Authorization: `Bearer ${CRON}` } });
  expect(await cron.json()).toMatchObject({ ok: true, maintenance: true });

  // Signing in still works, and says what to expect.
  const visitor = await (await browser.newContext({ locale: "zh-CN" })).newPage();
  await go(visitor, "/login");
  await expect(visitor.getByText("可以登录浏览，暂时不能保存修改").first()).toBeVisible();
  await snap(visitor, "maintenance-login");
  await visitor.context().close();

  // The administrator keeps working, and opens the site again.
  await go(page, "/today");
  await page.locator("[data-maintenance]").getByRole("link", { name: "去关闭" }).click();
  await expect(page).toHaveURL(/\/admin\/settings/);
  await page.getByRole("button", { name: "关闭维护模式" }).click();
  // Every running exam of the site is counted, and other specs may have left theirs open.
  await expect(page.getByText(/(^|\D)[1-9]\d* 场进行中的考试补回了暂停的时间/)).toBeVisible();
  await expect(page.locator("[data-maintenance]")).toHaveCount(0);

  // The exam goes on where it stopped; the answer given meanwhile is saved.
  await expect(banner).toHaveCount(0);
  await expect.poll(() => p.getByRole("timer").textContent()).not.toBe(stopped);
  await expect.poll(async () => (await withUser(uid, (tx) => tx<{ response: unknown }[]>`SELECT response FROM exam_items WHERE exam_id = ${examId}`))[0].response).toMatchObject({ kind: "judge" });
  await q.getByRole("button", { name: "保存题目" }).click();
  await expect(q).toHaveURL(/\/questions\/[0-9a-f-]{36}/);
  await phone.close();
});
