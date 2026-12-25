import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready } from "./fixtures";

const node = (page: Page, name: string) => page.locator(`g[data-item][aria-label="${name}"]`);
// Its name and its card: Firefox reports a box for the whole group that is far wider than what is drawn.
const nameOn = (page: Page, name: string) => node(page, name).locator("text");
const card = (page: Page, name: string) => node(page, name).locator("rect").first();

async function add(page: Page, kind: string, name?: string) {
  await page.getByRole("button", { name: `添加${kind}` }).click();
  if (name) await page.getByRole("textbox", { name: `${kind}名称` }).fill(name);
}

async function connect(page: Page, from: string, to: string) {
  await nameOn(page, from).click();
  await page.getByRole("button", { name: "连线", exact: true }).click();
  await nameOn(page, to).click();
}

async function insert(email: string, title: string) {
  const [{ id }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const board = { nodes: [{ id: "n1", kind: "cache", label: "参考缓存", x: 0, y: 0 }], edges: [] };
  const [row] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,prompt,key_points_md,answer_md)
      VALUES(${id},'design',${title},${tx.json({ board })},'设计一个短链服务','- 缓存扛住热点\n- 队列削峰','略') RETURNING id`,
    id,
  );
  return row.id;
}

async function practise(page: Page, id: string) {
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page).toHaveURL(/\/practice\/[0-9a-f-]{36}$/);
  await ready(page);
}

test("系统设计题: written with a reference board; drawn by dragging, keys and undo", async ({ page }) => {
  const email = await createAccount("design-author");
  await login(page, email);
  await go(page, "/questions/new");
  await ready(page);
  await page.locator("#prompt").fill("设计一个短链服务");
  await page.getByRole("radio", { name: "系统设计题" }).click();
  await add(page, "客户端");
  await add(page, "服务", "短链服务");
  await add(page, "消息队列");
  // The dot on the edge of the selected component is dragged onto another one.
  await nameOn(page, "客户端").click();
  const dot = (await page.locator('[data-handle="link"] circle').last().boundingBox())!;
  const target = (await card(page, "服务 短链服务").boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 30, target.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('g[data-item][aria-label="连线 客户端 到 短链服务"]')).toHaveCount(1);
  await page.getByPlaceholder("说明，如").fill("HTTP");
  // Enter goes back to the board instead of submitting the form.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/questions\/new/);
  await connect(page, "服务 短链服务", "消息队列");
  await expect(page.getByRole("button", { name: "异步" })).toHaveAttribute("aria-pressed", "true");

  // Dragging moves a component; undo puts it back; Delete removes it with its connections.
  const service = card(page, "服务 短链服务");
  const before = (await service.boundingBox())!;
  await page.mouse.move(before.x + 60, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 100, { steps: 6 });
  await page.mouse.up();
  expect((await service.boundingBox())!.y - before.y).toBeGreaterThan(50);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => Math.abs((await service.boundingBox())!.y - before.y)).toBeLessThan(6);
  await nameOn(page, "服务 短链服务").click();
  await node(page, "服务 短链服务").press("Delete");
  await expect(page.locator("g[data-item]")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(page.locator("g[data-item]")).toHaveCount(5);

  // The key points are what an answer is checked against.
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page.getByText("系统设计题至少写一条核心要点")).toBeVisible();
  await page.locator("#keyPointsMd").fill("- 缓存扛住热点\n- 队列削峰");
  await page.getByRole("button", { name: "保存题目" }).click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}/);
  await go(page, `${new URL(page.url()).pathname}?reveal=1`);
  await expect(page.getByRole("img", { name: "架构图：3 个组件，2 条连线" })).toBeVisible();
  const [{ answerKey }] = await withAdmin((tx) => tx<{ answerKey: { board: { edges: object[] } } }[]>`SELECT q.answer_key FROM questions q JOIN users u ON u.id=q.owner_id WHERE u.email=${email}`);
  expect(answerKey.board.edges).toMatchObject([{ label: "HTTP" }, { async: true }]);
});

test("系统设计题 in practice: the draft survives a reload, points are ticked, the AI goes point by point", async ({ page }) => {
  const email = await createAccount("design-practice", { sharedModel: true });
  const id = await insert(email, "短链服务");
  await login(page, email);
  await practise(page, id);
  await add(page, "服务", "短链服务");
  await add(page, "缓存", "热点数据");
  await connect(page, "服务 短链服务", "缓存 热点数据");
  // The page's own keys (S skips, Space reveals) do nothing while drawing.
  await node(page, "服务 短链服务").press("s");
  await page.getByLabel("设计说明").fill("缓存命中直接返回");
  await expect(page.getByText("本机草稿")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(page.locator("g[data-item]")).toHaveCount(3);
  await expect(page.getByLabel("设计说明")).toHaveValue("缓存命中直接返回");

  await page.getByRole("button", { name: "确认，查看要点" }).click();
  await expect(page.getByRole("img", { name: "架构图：2 个组件，1 条连线" })).toBeVisible();
  await expect(page.getByText("参考架构图").first()).toBeVisible();
  const points = page.getByRole("checkbox");
  await points.nth(0).click();
  await page.getByRole("button", { name: "AI 按要点点评" }).click();
  const review = page.getByRole("list", { name: "逐条点评" });
  await expect(review.getByRole("listitem")).toHaveCount(2);
  await expect(review.getByRole("img", { name: "已写到" })).toHaveCount(1);
  await expect(review).toContainText("方案里没有队列，可以补上。");
  await expect(page.getByText("面试官可能追问")).toBeVisible();
  await page.getByRole("button", { name: /^模糊/ }).click();
  await expect(page.getByText("已记为「模糊」")).toBeVisible();
  const [row] = await withAdmin((tx) => tx<{ response: { kind: string; board: { nodes: object[] } }; aiFeedback: { score: number } }[]>`
    SELECT i.response, i.ai_feedback FROM practice_session_items i JOIN users u ON u.id=i.owner_id WHERE u.email=${email}`);
  expect(row.response.board.nodes).toHaveLength(2);
  expect(row.aiFeedback.score).toBe(50);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the board opens over the whole screen, and the exam keeps what was drawn", async ({ page }) => {
    const email = await createAccount("design-phone");
    await insert(email, "短链服务");
    await login(page, email);
    await go(page, "/exams/new");
    await ready(page);
    await page.getByRole("button", { name: /开始考试/ }).click();
    await expect(page).toHaveURL(/\/exams\/[0-9a-f-]{36}/);
    await ready(page);
    await page.getByRole("button", { name: "打开画板" }).tap();
    const dialog = page.getByRole("dialog", { name: "我的架构图" });
    await expect(dialog).toBeVisible();
    await add(page, "客户端");
    await add(page, "服务", "短链服务");
    await nameOn(page, "客户端").tap();
    await page.getByRole("button", { name: "连线", exact: true }).tap();
    await nameOn(page, "服务 短链服务").tap();
    await expect(page.locator("g[data-item]")).toHaveCount(3);
    await noHorizontalOverflow(page);
    await dialog.getByRole("button", { name: "完成" }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("img", { name: "架构图：2 个组件，1 条连线" })).toBeVisible();
    await expect.poll(async () => (await withAdmin((tx) => tx<{ response: { board: { edges: object[] } } | null }[]>`SELECT i.response FROM exam_items i JOIN users u ON u.id=i.owner_id WHERE u.email=${email}`))[0].response?.board.edges.length).toBe(1);
    await page.reload();
    await expect(page.getByRole("img", { name: "架构图：2 个组件，1 条连线" })).toBeVisible();
    await noHorizontalOverflow(page);
  });
});
