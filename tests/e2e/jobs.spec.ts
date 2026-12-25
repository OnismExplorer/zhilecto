import { expect, test } from "@playwright/test";
import { withUser } from "../../src/lib/db/core";
import { createAccount, go, login, snap, userId } from "./fixtures";

test("求职进度: from an application to its interview, the reminder on Today, the 复盘 and the next stage", async ({ page }) => {
  const email = await createAccount("jobs", { sharedModel: true });
  const id = await userId(email);
  await login(page, email);
  await go(page, "/jobs");
  await page.getByRole("button", { name: "添加投递" }).click();
  let dialog = page.getByRole("dialog", { name: "添加投递" });
  await dialog.getByLabel("公司").fill("星河科技");
  await dialog.getByLabel("岗位", { exact: true }).fill("前端开发工程师");
  await dialog.getByLabel("岗位描述（JD）").fill("岗位职责：负责公司核心产品的前端开发。任职要求：熟悉 React 及其生态，了解浏览器渲染原理，有性能优化经验。");
  await dialog.getByRole("button", { name: "链接、地点、薪资和备注" }).click();
  await dialog.getByLabel("招聘链接").fill("jobs.example.com/1");
  await dialog.getByRole("button", { name: "添加", exact: true }).click();
  await expect(dialog).toBeHidden();

  const column = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(column("已投递").getByRole("link", { name: /星河科技/ })).toContainText("今天投递");

  // Dragged to another column, and put back from the message.
  await column("已投递").getByRole("link", { name: /星河科技/ }).dragTo(column("Offer"));
  await expect(column("Offer").getByRole("link", { name: /星河科技/ })).toBeVisible();
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(column("已投递").getByRole("link", { name: /星河科技/ })).toBeVisible();

  // An interview tomorrow moves it on.
  await column("已投递").getByRole("link", { name: /星河科技/ }).click();
  await expect(page.getByRole("heading", { name: "星河科技" })).toBeVisible();
  await expect(page.getByRole("link", { name: "打开招聘页面" })).toHaveAttribute("href", "https://jobs.example.com/1");
  await page.getByRole("button", { name: "安排面试" }).click();
  dialog = page.getByRole("dialog", { name: "安排面试" });
  await expect(dialog.getByLabel("第几轮")).toHaveValue("一面");
  await dialog.getByRole("combobox", { name: "时间" }).fill("明天 15 点");
  await dialog.getByRole("combobox", { name: "时间" }).press("Enter");
  // The panel closes at once; its wheels must not have a last word (they used to set 00:00).
  await page.waitForTimeout(300);
  await expect(dialog.getByRole("combobox", { name: "时间" })).toHaveValue(/15:00$/);
  // Turned by hand, a wheel does set the time.
  await dialog.getByRole("combobox", { name: "时间" }).click();
  // Once the panel has sprung in: a pointer put there during the animation and then kept
  // perfectly still leaves Chromium scrolling what was under it before.
  await page.waitForTimeout(600);
  await page.getByRole("listbox", { name: "时" }).hover();
  await page.mouse.wheel(0, -36);
  await expect(dialog.getByRole("combobox", { name: "时间" })).toHaveValue(/14:00$/);
  await page.getByRole("listbox", { name: "时" }).getByRole("option", { name: "15" }).click();
  await expect(dialog.getByRole("combobox", { name: "时间" })).toHaveValue(/15:00$/);
  await page.getByRole("button", { name: "完成" }).click();
  await dialog.getByLabel("会议或笔试链接").fill("https://meet.example.com/abc");
  await snap(page, "round-dialog");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByTestId("round")).toContainText("明天 15:00");
  await expect(page.getByTestId("job-stage")).toHaveText("面试中");
  await snap(page, "job-detail");
  await go(page, "/today");
  await expect(page.getByRole("list", { name: "需要处理" }).getByRole("link", { name: /明天 15:00 一面/ })).toContainText("星河科技");

  // Its plan, made from the job description, is for the day of the interview.
  await go(page, "/jobs");
  await column("面试中").getByRole("link", { name: /星河科技/ }).click();
  await page.getByRole("button", { name: "用岗位描述生成计划" }).click();
  const plan = page.getByRole("dialog", { name: "根据岗位描述生成学习计划" });
  await expect(plan.getByLabel("岗位描述")).toHaveValue(/性能优化/);
  await plan.getByRole("button", { name: "AI 分析" }).click();
  await expect(plan.getByLabel("计划名称")).toHaveValue("星河科技 前端开发工程师");
  await plan.getByRole("button", { name: /创建计划/ }).click();
  await expect(page.getByRole("link", { name: "星河科技 前端开发工程师" })).toBeVisible();

  // The interview is over: the 复盘 on Today, and what it said on the application.
  await withUser(id, (tx) => tx`UPDATE job_rounds SET starts_at = ${new Date(Date.now() - 86400_000)} WHERE ${tx.owner()}`);
  await go(page, "/today");
  const retro = page.getByRole("region", { name: "面试复盘" });
  await expect(retro).toContainText("「星河科技 一面」面试怎么样？");
  await retro.getByRole("button", { name: "通过了", exact: true }).click();
  await retro.getByLabel("被问到的题").fill("虚拟列表怎么实现");
  await retro.getByRole("button", { name: "保存复盘，存入 1 道题" }).click();
  await expect(page.getByTestId("retro-done")).toContainText("记下了 1 道面试真题");
  await go(page, "/jobs");
  await expect(column("面试中").getByRole("link", { name: /星河科技/ })).toContainText("一面通过，等下一轮");
  await column("面试中").getByRole("link", { name: /星河科技/ }).click();
  await expect(page.getByTestId("round")).toContainText("通过");
  await expect(page.getByRole("button", { name: "练这 1 道真题" })).toBeVisible();

  // A failed round ends it; deleting asks first.
  await page.getByRole("button", { name: "「一面」的操作" }).click();
  await page.getByRole("menuitem", { name: "标为未通过" }).click();
  await expect(page.getByTestId("job-stage")).toHaveText("未通过");
  await page.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menu", { name: "更多操作" }).getByRole("menuitem", { name: "删除" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByText("还没有投递记录")).toBeVisible();
});
