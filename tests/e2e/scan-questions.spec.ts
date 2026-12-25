import { expect, test } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready } from "./fixtures";

/** A picture drawn in the page, larger than what is sent. */
async function picture(page: import("@playwright/test").Page, text: string) {
  const data = await page.evaluate((t) => {
    const c = document.createElement("canvas");
    c.width = 3000;
    c.height = 4000;
    const x = c.getContext("2d")!;
    x.fillStyle = "#fffdf5";
    x.fillRect(0, 0, 3000, 4000);
    x.fillStyle = "#222";
    x.font = "160px sans-serif";
    x.fillText(t, 200, 500);
    return c.toDataURL("image/png").split(",")[1];
  }, text);
  return { name: `${text}.png`, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("拍照录题: pictures are sent small, become a draft beside them, and questions with their figure", async ({ page }) => {
  const email = await createAccount("scan", { sharedModel: true });
  await login(page, email);
  await go(page, "/questions/scan");
  await ready(page);
  await page.getByLabel("选择图片", { exact: true }).setInputFiles([await picture(page, "一"), await picture(page, "二")]);
  await expect(page.getByRole("img", { name: /第 \d 张/ })).toHaveCount(2);
  // Pasted, then taken out again.
  await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = c.height = 40;
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!)));
    const data = new DataTransfer();
    data.items.add(new File([blob], "截图.png", { type: "image/png" }));
    // Not a ClipboardEvent: Firefox empties the data of one made by a script.
    window.dispatchEvent(Object.defineProperty(new Event("paste", { cancelable: true }), "clipboardData", { value: data }));
  });
  await expect(page.getByRole("img", { name: "第 3 张" })).toBeVisible();
  await page.getByRole("button", { name: "移除第 3 张" }).click();
  const sent = page.waitForRequest("**/api/ai/scan");
  await page.getByRole("button", { name: "识别这 2 张" }).click();
  expect(Number((await (await sent).allHeaders())["content-length"])).toBeLessThan(1_500_000);
  await expect(page.getByLabel("题干").first()).toHaveValue(/^如图，电路中的总电阻是多少？\n\n已知 \$R_1=2\$。\n\n!\[题目配图\]\(\/api\/attachments\//);
  await expect(page.getByLabel("选项 A 是正确答案")).toBeChecked();
  await noHorizontalOverflow(page);
  await page.getByLabel("题干").nth(1).fill("平衡二叉树怎么判断？");
  await page.getByRole("button", { name: "加入题库（2 道）" }).click();
  await expect(page.getByText("已加入题库 2 道")).toBeVisible();
  await expect(page.getByText("也可以直接粘贴截图")).toBeVisible();
  const rows = await withAdmin((tx) => tx<{ type: string; prompt: string; sourceNote: string; mime: string | null }[]>`
    SELECT q.type, q.prompt, q.source_note, (SELECT max(mime) FROM attachments a WHERE a.owner_id = q.owner_id) AS mime FROM questions q JOIN users u ON u.id = q.owner_id WHERE u.email = ${email} ORDER BY q.type`);
  expect(rows).toMatchObject([{ type: "essay", prompt: "平衡二叉树怎么判断？", sourceNote: "拍照录题", mime: "image/jpeg" }, { type: "single" }]);
});

test("拍照录题 refuses what is not a picture", async ({ page }) => {
  await login(page, await createAccount("scan-bad", { sharedModel: true }));
  await go(page, "/questions/scan");
  await ready(page);
  const input = page.getByLabel("选择图片", { exact: true });
  await input.setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await expect(page.getByText("PDF 请用「导入")).toBeVisible();
  await input.setInputFiles({ name: "坏图.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("「坏图.png」读不了")).toBeVisible();
  const status = await page.evaluate(async () => {
    const body = new FormData();
    body.append("image", new File(["<svg/>"], "x.png", { type: "image/png" }));
    return (await fetch("/api/ai/scan", { method: "POST", body })).status;
  });
  expect(status).toBe(400);
});
