import { expect, test } from "@playwright/test";
import { createAccount, go, login, snap } from "./fixtures";

const RESUME = `林晓 · 13800138000 · lin@example.com

## 项目经历

商品详情页性能优化：负责首屏优化，引入 SSR 与图片懒加载，首屏时间降低 40%。

活动搭建平台：从零搭建低代码活动平台，上线 300 多个活动页。`;

test("简历深挖: from a résumé to its projects, the follow-ups, the report and the questions kept", async ({ page }) => {
  const email = await createAccount("resume", { sharedModel: true });
  await login(page, email);
  await go(page, "/jobs");
  await page.getByRole("button", { name: "添加投递" }).click();
  let dialog = page.getByRole("dialog", { name: "添加投递" });
  await dialog.getByLabel("公司").fill("星河科技");
  await dialog.getByLabel("岗位", { exact: true }).fill("前端开发工程师");
  await dialog.getByRole("button", { name: "添加", exact: true }).click();
  await expect(dialog).toBeHidden();

  // The résumé is read here, looked over, and its projects are found (without the contacts).
  await go(page, "/interview");
  await page.getByRole("navigation", { name: "面试方式" }).getByRole("link", { name: "简历深挖" }).click();
  await expect(page).toHaveURL(/\/interview\/resume$/);
  await page.locator('input[type="file"]').setInputFiles({ name: "前端简历.md", mimeType: "text/markdown", buffer: Buffer.from(RESUME) });
  dialog = page.getByRole("dialog", { name: "添加简历" });
  await expect(dialog.getByLabel("名称")).toHaveValue("前端简历");
  await expect(dialog.getByLabel("内容")).toHaveValue(/活动搭建平台/);
  await dialog.getByRole("button", { name: "保存并识别项目" }).click();
  await expect(dialog).toBeHidden();
  const projects = page.getByRole("radiogroup", { name: "深挖哪一段" });
  await expect(projects.getByRole("radio")).toHaveCount(3);
  await expect(projects.getByRole("radio", { name: /商品详情页性能优化/ })).toBeChecked();
  await page.getByLabel("针对的岗位").click();
  await page.getByRole("option", { name: "星河科技 · 前端开发工程师" }).click();
  await page.getByRole("radio", { name: "5 问" }).click();
  await snap(page, "resume-start");
  await page.getByRole("button", { name: "开始深挖" }).click();
  await page.waitForURL(/\/interview\/resume\/[\w-]+$/);

  // Question, reply, a follow-up; leaving and coming back goes on where it was.
  await expect(page.getByText("结合你应聘的前端岗位，先介绍一下这个项目的背景")).toBeAttached();
  await page.getByLabel("我的回答").fill("我负责首屏优化，把服务端渲染接进了详情页。");
  await page.getByRole("button", { name: "回答", exact: true }).click();
  await expect(page.getByText("面试官 · 追问")).toBeVisible();
  await expect(page.getByText("职责讲清楚了。")).toBeVisible();
  await page.reload();
  await expect(page.getByText("我负责首屏优化，把服务端渲染接进了详情页。")).toBeVisible();
  await expect(page.getByText("第 2 / 5 问")).toBeVisible();
  await snap(page, "resume-talk");
  await page.getByRole("button", { name: "跳过" }).click();
  await expect(page.getByText("第 3 / 5 问")).toBeVisible();
  await page.getByRole("button", { name: "结束" }).click();
  await page.getByRole("dialog", { name: "现在结束？" }).getByRole("button", { name: "结束" }).click();

  // The report, and what was answered goes into the library.
  await expect(page.getByRole("heading", { name: "这场深挖的总结" })).toBeVisible();
  await expect(page.getByText("「降低 40%」没有说明对比的基线")).toBeVisible();
  await page.getByRole("button", { name: "更好的答法" }).click();
  await expect(page.getByText("我负责详情页的首屏优化。【补充：团队人数】")).toBeVisible();
  await snap(page, "resume-report");
  await page.getByRole("button", { name: "把这些问题存进题库" }).click();
  await page.getByRole("region", { name: "存进题库" }).getByRole("button", { name: /加入题库/ }).click();
  await expect(page.getByText("已加入题库 1 道")).toBeVisible();
  await expect(page.getByText("问题已经处理过")).toBeVisible();
  await go(page, "/questions?q=首屏");
  await expect(page.getByRole("link", { name: /商品详情页性能优化/ }).first()).toBeVisible();

  await go(page, "/interview/resume");
  await expect(page.getByRole("link", { name: /商品详情页性能优化/ })).toContainText("回答 1 问");
});
