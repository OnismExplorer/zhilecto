import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, importTypedCsv, login, ready, reload } from "./fixtures";

async function ownerId(email: string) {
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  return id;
}

async function questionId(email: string, externalId: string) {
  const owner = await ownerId(email);
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE owner_id=${owner} AND external_id=${externalId}`, owner);
  return id;
}

async function practise(page: Page, id: string) {
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
}

test("free practice: tag, difficulty and favourites narrow the pool; setups are saved and re-applied", async ({ page }) => {
  await login(page, await createAccount("free-filters"));
  await importTypedCsv(page);
  await go(page, "/today");
  await ready(page);
  await page.getByRole("radio", { name: /自由练习/ }).click();
  await expect(page.getByText(/可选范围 8 道/)).toBeVisible();

  // Tags are a multi-select: a second click on a chosen tag clears it again.
  await page.locator("#practice-tag").click();
  const tag = page.getByRole("option", { name: /^事件循环/ });
  await tag.click();
  await expect(page.getByText(/可选范围 3 道/)).toBeVisible();
  await expect(tag).toHaveAttribute("aria-selected", "true");
  await tag.click();
  await expect(page.getByText(/可选范围 8 道/)).toBeVisible();
  await tag.click();
  await expect(page.getByText(/可选范围 3 道/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#practice-tag")).toContainText("事件循环");
  // Less used conditions wait under 更多条件.
  await expect(page.getByRole("group", { name: "难度" })).toHaveCount(0);
  await page.getByRole("button", { name: /更多条件/ }).click();
  await page.getByRole("group", { name: "难度" }).getByRole("button", { name: "简单" }).click();
  await expect(page.getByText(/可选范围 1 道/)).toBeVisible();
  await page.getByRole("button", { name: "只练收藏" }).click();
  await expect(page.getByText(/没有符合条件的题目，放宽一些条件试试/)).toBeVisible();
  await expect(page.getByRole("button", { name: /开始练习/ })).toBeDisabled();
  await page.getByRole("button", { name: "只练收藏" }).click();

  await page.getByRole("button", { name: "保存组合" }).click();
  const dialog = page.getByRole("dialog", { name: "保存练习组合" });
  await dialog.getByLabel("名称").fill("事件循环简单题");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已保存组合「事件循环简单题」")).toBeVisible();

  // After a reload the setup is one tap away.
  await reload(page);
  await ready(page);
  await page.getByRole("radio", { name: /自由练习/ }).click();
  await expect(page.getByText(/可选范围 8 道/)).toBeVisible();
  await page.getByRole("list", { name: "常用组合" }).getByRole("button", { name: "事件循环简单题", exact: true }).click();
  await expect(page.getByText(/可选范围 1 道/)).toBeVisible();
  await page.getByRole("button", { name: /开始练习 · 1 道/ }).click();
  await expect(page).toHaveURL(/\/practice\//);
  await expect(page.getByText("事件循环每执行完一个")).toBeVisible();
});

test("wrong answer: AI explains the mistake, drafts similar questions; a personal note sticks to the question", async ({ page }) => {
  const email = await createAccount("ai-review", { sharedModel: true });
  await login(page, email);
  await importTypedCsv(page);
  const id = await questionId(email, "type-net-304");
  await practise(page, id);

  await page.getByRole("radio", { name: /200 OK/ }).click();
  await expect(page.getByText("已收进错题本，再答对两次就会移出")).toBeVisible();
  await page.getByRole("button", { name: "AI 分析错因" }).click();
  const review = page.getByRole("region", { name: "AI 错因分析" });
  await expect(review).toContainText("你选了 B（协商缓存）");
  await expect(review).toContainText("可能的误区：把强缓存和协商缓存的触发条件弄反了。");
  await review.getByRole("radio", { name: "1 道" }).click();
  await review.getByRole("button", { name: "生成相似题" }).click();
  await expect(page.getByText("已生成 1 道相似题")).toBeVisible();

  await page.getByRole("button", { name: /写笔记/ }).click();
  await page.getByRole("textbox", { name: "我的笔记" }).fill("304 = 协商缓存命中，强缓存根本不发请求");
  await page.getByRole("button", { name: "保存笔记" }).click();
  await expect(page.getByText("笔记已保存")).toBeVisible();
  await expect(page.getByRole("region", { name: "我的笔记" })).toContainText("强缓存根本不发请求");

  // The draft waits in the inbox; the note shows on the question page.
  await go(page, "/manage/ai");
  await expect(page.getByText(/举一反三：协商缓存命中时/)).toBeVisible();
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByText("先想一想，再看答案").click();
  await expect(page.getByRole("region", { name: "我的笔记" })).toContainText("强缓存根本不发请求");
  await expect(page.getByRole("button", { name: "举一反三" })).toBeVisible();
});

test("topics nest, fold and change in bulk; unused ones are cleaned up", async ({ page }) => {
  await login(page, await createAccount("nested"));
  await importTypedCsv(page);
  await go(page, "/manage/topics");
  await ready(page);
  const list = page.getByRole("region", { name: "专题列表" });
  await list.getByRole("button", { name: "计算机网络 的更多操作" }).click();
  await page.getByRole("menuitem", { name: "新建子专题" }).click();
  const dialog = page.getByRole("dialog", { name: "新建专题" });
  await dialog.getByLabel("名称").fill("HTTP 缓存");
  await expect(dialog.locator("#taxonomy-parent")).toContainText("计算机网络");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("已新建专题「HTTP 缓存」")).toBeVisible();
  await expect(list.getByText("未使用", { exact: true })).toBeVisible();

  await list.getByRole("button", { name: "折叠 计算机网络 的子专题" }).click();
  await expect(list.getByRole("link", { name: "HTTP 缓存：查看详情" })).toHaveCount(0);
  await expect(list.getByText("1 个子专题")).toBeVisible();
  await list.getByRole("button", { name: "展开 计算机网络 的子专题" }).click();

  await list.getByRole("checkbox", { name: "选择 计算机网络" }).click();
  await list.getByRole("checkbox", { name: "选择 JavaScript" }).click();
  await page.getByRole("button", { name: "改颜色" }).click();
  const colour = page.getByRole("dialog", { name: "修改 2 个专题的颜色" });
  await colour.getByRole("radio", { name: "青", exact: true }).click();
  await colour.getByRole("button", { name: "应用" }).click();
  await expect(page.getByText("已修改 2 个专题的颜色")).toBeVisible();
  await expect(list.locator('[data-label="teal"]')).toHaveCount(2);

  // The subtopic's page shows where it sits.
  await list.getByRole("link", { name: "HTTP 缓存：查看详情" }).click();
  await expect(page.getByRole("navigation", { name: "上级专题" })).toContainText("计算机网络");
  await page.getByRole("link", { name: "计算机网络", exact: true }).click();
  await expect(page.getByRole("region", { name: /^子专题/ })).toContainText("HTTP 缓存");

  await go(page, "/manage/topics");
  await ready(page);
  await page.getByRole("button", { name: /清理未使用 1/ }).click();
  await page.getByRole("button", { name: "清理", exact: true }).click();
  await expect(page.getByText("已清理 1 个专题")).toBeVisible();
  await expect(list.getByRole("link", { name: "HTTP 缓存：查看详情" })).toHaveCount(0);
});

test("review forecast on the overview; a study plan drafted from a job description", async ({ page }) => {
  const email = await createAccount("jd-plan", { sharedModel: true });
  await login(page, email);
  await importTypedCsv(page);
  await go(page, "/insights");
  const forecast = page.getByRole("region", { name: "未来 30 天复习量" });
  await expect(forecast).toContainText("未学的新题");
  await expect(forecast).toContainText("8 道");
  // Nothing planned yet: a sentence says so instead of empty axes.
  await expect(forecast).toContainText("还没有安排复习");
  await expect(forecast.getByRole("listitem")).toHaveCount(0);
  // One review due in three days: 30 columns, that day's with its count.
  const owner = await ownerId(email);
  const due = new Date(Date.now() + 3 * 86400_000);
  await withAdmin(
    (tx) => tx`
      INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at)
      SELECT id, owner_id, 'good', 1, 1, ${new Date()}, ${due} FROM questions WHERE owner_id = ${owner} ORDER BY id LIMIT 1`,
    owner,
  );
  await reload(page);
  await expect(forecast.getByRole("listitem")).toHaveCount(30);
  await forecast.getByRole("listitem").nth(3).hover();
  await expect(forecast).toContainText("题目 1 道");
  await forecast.getByRole("listitem").nth(29).hover();
  await expect(forecast).toContainText("题目 0 道");

  await go(page, "/plans");
  await ready(page);
  await page.getByRole("button", { name: "根据岗位描述生成" }).click();
  const dialog = page.getByRole("dialog", { name: "根据岗位描述生成学习计划" });
  await dialog.getByLabel("岗位描述").fill("岗位职责：负责核心产品前端开发。任职要求：精通 React 及其生态，熟悉 HTTP 协议与浏览器缓存，有性能优化经验者优先。");
  await dialog.getByRole("button", { name: "AI 分析" }).click();
  const areas = dialog.getByRole("list", { name: "岗位要求的领域" });
  await expect(areas).toContainText("计算机网络与 HTTP 缓存");
  await expect(areas).toContainText("→ 专题「计算机网络」 · 4 道题");
  await expect(areas).toContainText("新专题，还没有题目");
  await expect(dialog.getByRole("checkbox", { name: "准备 性能优化" })).not.toBeChecked();
  await expect(dialog.getByText("将新建专题：「React」")).toBeVisible();
  await dialog.getByRole("button", { name: /创建计划 · 2 个专题/ }).click();
  await expect(page).toHaveURL(/\/plans\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "前端面试冲刺" })).toBeVisible();
  await expect(page.getByText("已创建计划「前端面试冲刺」")).toBeVisible();
  await go(page, "/manage/ai");
  await expect(page.getByText("岗位面试题：前端开发工程师")).toBeVisible();
});

test("coding with a custom checker: any correct output passes in the browser", async ({ page }) => {
  const email = await createAccount("checker");
  const owner = await ownerId(email);
  const checker = [
    'const { input, output } = JSON.parse(require("fs").readFileSync(0, "utf8"));',
    "const n = Number(input.trim());",
    "const [a, b] = output.trim().split(/\\s+/).map(Number);",
    'console.log(a > 0 && b > 0 && a + b === n ? "AC" : "WA");',
  ].join("\n");
  const [q] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','拆分',${tx.json({ language: "javascript", starter: "", mode: "acm", comparison: "checker", checker: { language: "javascript", code: checker }, samples: [{ stdin: "4\n", expected: "2 2\n" }] })},
        ${tx.json([{ stdin: "7\n", expected: "3 4\n" }])},'输出任意两个和为 n 的正整数。','任意拆分即可') RETURNING id`,
    owner,
  );
  await login(page, email);
  await practise(page, q.id);
  await expect(page.getByText("自定义判题：输出任一正确答案即可")).toBeVisible();
  const code = page.locator(".cm-content");
  await code.fill('const n = Number(require("fs").readFileSync(0, "utf8").trim());\nconsole.log(1, 1);');
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText("答案错误 · 0 / 1", { timeout: 30_000 });
  // 1 + (n − 1): different from the reference outputs, accepted by the checker.
  await code.fill('const n = Number(require("fs").readFileSync(0, "utf8").trim());\nconsole.log(1, n - 1);');
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByRole("region", { name: "提交结果" })).toContainText("通过 · 1 / 1", { timeout: 30_000 });
});
