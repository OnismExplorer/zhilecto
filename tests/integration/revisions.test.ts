import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion, getQuestion, savePersonalAnswer, updateQuestion } from "@/features/questions/service";
import { createKnowledge, getKnowledge, updateKnowledge } from "@/features/knowledge/service";
import { countRevisions, KEEP, listRevisions, SESSION_MS } from "@/features/revisions/service";
import { restoreKnowledgeRevision, restoreQuestionRevision } from "@/features/revisions/restore";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

/** Pretends the last change was made long enough ago to start a new editing session. */
const later = (owner: string, table: "questions" | "knowledge_items", id: string) =>
  withAdmin((tx) => tx`UPDATE ${tx.ident(table)} SET updated_at = ${new Date(Date.now() - SESSION_MS - 60_000)} WHERE id = ${id}`, owner);

async function newQuestion(user: string, extra: Partial<typeof QUESTION> = {}) {
  const { id } = await withUser(user, (tx) => createQuestion(tx, user, { ...QUESTION, ...extra }));
  return id;
}
const version = async (user: string, id: string) => (await withUser(user, (tx) => getQuestion(tx, id)))!.version;
const restore = async (user: string, id: string, revisionId: string) => {
  const v = await version(user, id);
  return withUser(user, (tx) => restoreQuestionRevision(tx, user, id, revisionId, v));
};
type QuestionChange = Partial<Omit<typeof QUESTION, "difficulty">> & { difficulty?: "easy" | "medium" | "hard" };
const edit = async (user: string, id: string, change: QuestionChange) =>
  withUser(user, async (tx) => updateQuestion(tx, user, id, (await getQuestion(tx, id))!.version, { ...QUESTION, ...change }));

describe("question history", () => {
  it("keeps the state before each editing session, not every save within one", async () => {
    const u = await createUser();
    const id = await newQuestion(u);
    await later(u, "questions", id);
    await edit(u, id, { answerMd: "第二版答案" });
    // A second save within the session: no new revision.
    await edit(u, id, { answerMd: "第二版答案（改了个字）" });
    let revs = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({ version: 1, snapshot: { answerMd: "完整答案", topic: "计算机网络", tags: ["HTTP"] } });

    // After a pause, the next session keeps the state it started from.
    await later(u, "questions", id);
    await edit(u, id, { answerMd: "第三版答案", tags: ["HTTP", "缓存"] });
    revs = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(revs.map((r) => r.snapshot.answerMd)).toEqual(["第二版答案（改了个字）", "完整答案"]);
  });

  it("does not keep a revision when nothing in the content changed", async () => {
    const u = await createUser();
    const id = await newQuestion(u);
    await later(u, "questions", id);
    // Same content, tags in another order and topic in another case.
    await edit(u, id, { tags: ["http"], topic: "计算机网络" });
    expect(await withUser(u, (tx) => countRevisions(tx, "question", id))).toBe(0);
  });

  it("keeps my answer's earlier text too", async () => {
    const u = await createUser();
    const id = await newQuestion(u, { personalAnswerMd: "我最初的理解" });
    await later(u, "questions", id);
    await withUser(u, async (tx) => savePersonalAnswer(tx, id, (await getQuestion(tx, id))!.version, "后来的理解"));
    const [rev] = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(rev.snapshot.personalAnswerMd).toBe("我最初的理解");
  });

  it("restores an earlier version as a new edit, keeping the one it replaces and the links", async () => {
    const u = await createUser();
    const { id: k } = await withUser(u, (tx) => createKnowledge(tx, u, KNOWLEDGE));
    const id = await newQuestion(u, { knowledgeIds: [k] });
    await later(u, "questions", id);
    await edit(u, id, { answerMd: "改坏了", difficulty: "hard", tags: [], knowledgeIds: [k] });
    const [rev] = await withUser(u, (tx) => listRevisions(tx, "question", id));

    // A stale version is refused, like any edit.
    await expect(withUser(u, (tx) => restoreQuestionRevision(tx, u, id, rev.id, 1))).rejects.toMatchObject({ code: "CONFLICT" });

    await restore(u, id, rev.id);
    const q = (await withUser(u, (tx) => getQuestion(tx, id)))!;
    expect(q).toMatchObject({ answerMd: "完整答案", difficulty: "medium", topicName: "计算机网络" });
    expect(q.tags.map((t) => t.name)).toEqual(["HTTP"]);
    expect(q.knowledge.map((x) => x.id)).toEqual([k]);
    // Restoring within the same session still keeps what it replaced.
    const revs = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(revs.map((r) => r.snapshot.answerMd)).toEqual(["改坏了", "完整答案"]);
  });

  it("keeps a renamed topic's new name, and brings back a deleted one", async () => {
    const u = await createUser();
    const id = await newQuestion(u);
    await later(u, "questions", id);
    await edit(u, id, { topic: "其他专题" });
    const [rev] = await withUser(u, (tx) => listRevisions(tx, "question", id));
    await withUser(u, (tx) => tx`UPDATE topics SET name = '网络基础' WHERE ${tx.owner()} AND name = '计算机网络'`);
    await restore(u, id, rev.id);
    expect((await withUser(u, (tx) => getQuestion(tx, id)))!.topicName).toBe("网络基础");

    await later(u, "questions", id);
    await edit(u, id, { topic: "其他专题" });
    await withUser(u, (tx) => tx`DELETE FROM topics WHERE ${tx.owner()} AND name = '网络基础'`);
    await restore(u, id, rev.id);
    expect((await withUser(u, (tx) => getQuestion(tx, id)))!.topicName).toBe("计算机网络");
  });

  it("is private to its owner, bounded, and goes with the question", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const id = await newQuestion(u);
    await later(u, "questions", id);
    await edit(u, id, { answerMd: "v2" });
    const [rev] = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(await withUser(other, (tx) => listRevisions(tx, "question", id))).toEqual([]);
    await expect(withUser(other, (tx) => restoreQuestionRevision(tx, other, id, rev.id, 2))).rejects.toMatchObject({ code: "NOT_FOUND" });

    for (let i = 0; i < KEEP + 3; i++) {
      await later(u, "questions", id);
      await edit(u, id, { answerMd: `版本 ${i}` });
    }
    expect(await withUser(u, (tx) => countRevisions(tx, "question", id))).toBe(KEEP);
    const newest = await withUser(u, (tx) => listRevisions(tx, "question", id));
    expect(newest[0].snapshot.answerMd).toBe(`版本 ${KEEP + 1}`);

    await withUser(u, (tx) => tx`DELETE FROM questions WHERE ${tx.owner()} AND id = ${id}`);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM question_revisions WHERE question_id = ${id}`)).toHaveLength(0);
  });
});

describe("knowledge history", () => {
  it("keeps and restores earlier versions of a note, keeping its linked questions", async () => {
    const u = await createUser();
    const q = await newQuestion(u);
    const { id } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, bodyMd: "第一版正文\n第二段", questionIds: [q] }));
    await later(u, "knowledge_items", id);
    const v = (await withUser(u, (tx) => getKnowledge(tx, id)))!.version;
    await withUser(u, (tx) => updateKnowledge(tx, u, id, v, { ...KNOWLEDGE, title: "HTTP 缓存（新）", bodyMd: "重写的正文", questionIds: [q] }));
    const [rev] = await withUser(u, (tx) => listRevisions(tx, "knowledge", id));
    expect(rev.snapshot).toMatchObject({ title: "HTTP 缓存", bodyMd: "第一版正文\n第二段", topic: "计算机网络" });

    const now = (await withUser(u, (tx) => getKnowledge(tx, id)))!.version;
    await withUser(u, (tx) => restoreKnowledgeRevision(tx, u, id, rev.id, now));
    const k = (await withUser(u, (tx) => getKnowledge(tx, id)))!;
    expect(k).toMatchObject({ title: "HTTP 缓存", bodyMd: "第一版正文\n第二段" });
    expect(k.questions.map((x) => x.id)).toEqual([q]);
    expect(await withUser(u, (tx) => countRevisions(tx, "knowledge", id))).toBe(2);
  });
});
