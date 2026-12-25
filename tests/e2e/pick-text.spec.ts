import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, ready } from "./fixtures";

const BODY = "## 事件循环\n\n先看这里。事件循环每执行完一个宏任务，就会清空 `微任务队列`。下一句不要选。\n\n- 复杂度是 $O(n^2)$ 的排序很慢\n";

async function setup(name: string) {
  const email = await createAccount(name);
  const id = await withAdmin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`;
    const [t] = await tx<{ id: string }[]>`INSERT INTO topics(owner_id,name) VALUES(${u.id},'浏览器') RETURNING id`;
    const [k] = await tx<{ id: string }[]>`INSERT INTO knowledge_items(owner_id,title,body_md,topic_id) VALUES(${u.id},'事件循环笔记',${BODY},${t.id}) RETURNING id`;
    return k.id;
  });
  return { email, id };
}

/** Selects `text` as a reader does: the selection changes, then the pointer comes up. */
async function select(page: Page, text: string) {
  await page.evaluate((text) => {
    const walker = document.createTreeWalker(document.querySelector(".prose-zl")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const at = n.data.indexOf(text);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at);
      range.setEnd(n, at + text.length);
      const s = getSelection()!;
      s.removeAllRanges();
      s.addRange(range);
      return;
    }
    throw new Error("no such text");
  }, text);
}

test("a word picked in a note becomes a fill-in, a sentence a question and answer", async ({ page }) => {
  const { email, id } = await setup("pick-text");
  await login(page, email);
  await go(page, `/knowledge/${id}`);
  await ready(page);

  await select(page, "宏任务");
  const bar = page.getByRole("toolbar", { name: "用选中的文字出题" });
  await expect(bar).toBeVisible();
  // Nothing to ask for without a model.
  await expect(bar.getByRole("button", { name: "AI 出题" })).toHaveCount(0);
  await bar.getByRole("button", { name: "挖空" }).click();
  const dialog = page.getByRole("dialog", { name: "划线出题" });
  // The whole sentence, and only it.
  await expect(dialog.getByRole("group")).toHaveText("事件循环每执行完一个宏任务，就会清空 微任务队列。");
  await expect(dialog.getByLabel("空 1 的答案")).toHaveValue("宏任务");
  await dialog.getByRole("button", { name: "微任务队列" }).click();
  await expect(dialog.getByLabel("空 2 的答案")).toHaveValue("微任务队列");
  await dialog.getByLabel("空 2 的答案").fill("微任务队列 | 微任务");
  await dialog.getByRole("button", { name: "加入题库" }).click();
  await expect(page.getByText("填空题已加入题库")).toBeVisible();
  await expect(dialog).toBeHidden();
  // Linked to the note at once, and its sentence is marked.
  await expect(page.getByRole("link", { name: /事件循环每执行完一个 ___/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => CSS.highlights?.get("zl-carded")?.size ?? 0)).toBe(1);

  const [q] = await withAdmin((tx) => tx<{ prompt: string; answerKey: unknown; answerMd: string; sourceNote: string; topic: string }[]>`
    SELECT q.prompt, q.answer_key, q.answer_md, q.source_note, t.name AS topic FROM questions q JOIN question_knowledge qk ON qk.question_id=q.id JOIN topics t ON t.id=q.topic_id WHERE qk.knowledge_id=${id}`);
  expect(q).toEqual({
    prompt: "事件循环每执行完一个 ___ ，就会清空 ___ 。",
    answerKey: { blanks: [["宏任务"], ["微任务队列", "微任务"]], ordered: true, caseSensitive: false },
    answerMd: "事件循环每执行完一个宏任务，就会清空 `微任务队列`。",
    sourceNote: "划线自「事件循环笔记」",
    topic: "浏览器",
  });

  await select(page, "先看这里。");
  await bar.getByRole("button", { name: "做成问答" }).click();
  await dialog.getByRole("button", { name: "加入题库" }).click();
  await expect(dialog.getByRole("alert")).toContainText("写一个问题");
  await dialog.getByLabel("问题").fill("先看哪里？");
  await dialog.getByRole("button", { name: "加入题库" }).click();
  await expect(page.getByText("问答题已加入题库")).toBeVisible();
  await expect(page.getByRole("link", { name: "先看哪里？" })).toBeVisible();
  // Nothing selected: no bar.
  await page.locator("h1").click();
  await expect(bar).toBeHidden();
});
