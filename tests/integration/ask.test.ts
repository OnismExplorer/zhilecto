import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { findPassages, saveAnswer } from "@/features/ai/ask";
import { createKnowledge, getKnowledge } from "@/features/knowledge/service";
import { createQuestion, setArchived } from "@/features/questions/service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("问资料", () => {
  it("finds the passages a question is about, in this account only, without archived ones", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const note = (tx: Parameters<Parameters<typeof withUser>[1]>[0], owner: string, title: string, bodyMd: string) => createKnowledge(tx, owner, { ...KNOWLEDGE, title, summary: "", bodyMd, topic: "", tags: [], questionIds: [] });
    await withUser(u, async (tx) => {
      await note(tx, u, "TCP 笔记", "## 三次握手\n\nSYN、SYN+ACK、ACK。\n\n## 四次挥手\n\n主动关闭方最后停在 TIME_WAIT，等待 2MSL。");
      await note(tx, u, "菜谱", "红烧肉要小火慢炖。");
      await createQuestion(tx, u, { ...QUESTION, prompt: "TCP 挥手为什么是四次？", keyPointsMd: "- 半关闭", answerMd: "收到 FIN 时可能还有数据要发。", topic: "", tags: [] });
      const { id } = await createQuestion(tx, u, { ...QUESTION, prompt: "归档的挥手题", topic: "", tags: [] });
      await setArchived(tx, id, true);
    });
    await withUser(other, (tx) => note(tx, other, "别人的 TCP 挥手", "挥手挥手挥手"));

    const { passages, terms } = await withUser(u, (tx) => findPassages(tx, "我笔记里怎么讲 TCP 挥手的？"));
    expect(terms).toEqual(expect.arrayContaining(["TCP"]));
    expect(passages[0]).toMatchObject({ title: "TCP 笔记", heading: "四次挥手", doc: { kind: "knowledge" } });
    expect(passages.some((p) => p.doc.kind === "question" && p.title.includes("四次"))).toBe(true);
    expect(passages.map((p) => p.title).join()).not.toMatch(/菜谱|归档|别人/);
    // A follow-up leans on the question before it.
    const next = await withUser(u, (tx) => findPassages(tx, "为什么要等待？", "TCP 挥手"));
    expect(next.passages[0].heading).toBe("四次挥手");
    expect((await withUser(u, (tx) => findPassages(tx, "量子纠缠"))).passages).toEqual([]);
  });

  it("keeps an answer as a note linked to its sources", async () => {
    const u = await createUser();
    const { noteId, questionId } = await withUser(u, async (tx) => ({
      noteId: (await createKnowledge(tx, u, { ...KNOWLEDGE, title: "TCP 笔记", topic: "", tags: [], questionIds: [] })).id,
      questionId: (await createQuestion(tx, u, { ...QUESTION, topic: "", tags: [] })).id,
    }));
    const saved = await withUser(u, (tx) =>
      saveAnswer(tx, u, { question: "挥手几次？", answerMd: "四次[1][2]。", sources: [{ kind: "knowledge", id: noteId, title: "TCP 笔记" }, { kind: "question", id: questionId, title: "题" }, { kind: "question", id: randomUUID(), title: "不存在" }] }),
    );
    const k = (await withUser(u, (tx) => getKnowledge(tx, saved.id)))!;
    expect(k.title).toBe("挥手几次？");
    expect(k.bodyMd).toMatch(/^四次。\n\n## 整理自/);
    expect(k.bodyMd).toContain(noteId);
    expect(k.questions.map((q) => q.id)).toEqual([questionId]);
  });
});
