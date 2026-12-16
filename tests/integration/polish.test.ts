import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { createSession, openSessionView } from "@/features/practice/service";
import { createExam, getExamView, submitExam } from "@/features/exams/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { bulkTaxonomy, listTags, listTopics, updateTaxonomy } from "@/features/taxonomy/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("custom label colours", () => {
  it("stores #rrggbb on topics and tags, keeps it in backups, and the database refuses anything else", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "网络", tags: ["HTTP", "缓存"] }));
    const [topic] = await withUser(u, (tx) => listTopics(tx));
    await withUser(u, (tx) => updateTaxonomy(tx, "topic", topic.id, { name: "网络", color: "#6c5ce7", description: "" }));
    const tags = await withUser(u, (tx) => listTags(tx));
    await withUser(u, (tx) => bulkTaxonomy(tx, u, "tag", tags.map((t) => t.id), { op: "color", color: "#00b894" }));
    expect((await withUser(u, (tx) => listTopics(tx)))[0].color).toBe("#6c5ce7");
    expect((await withUser(u, (tx) => listTags(tx))).map((t) => t.color)).toEqual(["#00b894", "#00b894"]);
    await expect(withUser(u, (tx) => tx`UPDATE topics SET color = '#XYZ123' WHERE ${tx.owner()}`)).rejects.toThrow();
    await expect(withUser(u, (tx) => tx`UPDATE tags SET color = 'navy' WHERE ${tx.owner()}`)).rejects.toThrow();

    const b = await createUser("b");
    const raw = await exportBackup(u);
    await withUser(b, (tx) => commitRestore(tx, b, raw, randomUUID()));
    expect((await withUser(b, (tx) => listTopics(tx)))[0].color).toBe("#6c5ce7");
  });
});

describe("result data for mastery", () => {
  it("practice items and exam results carry tags and the topic colour", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, type: "judge", answerKey: { correct: true }, topic: "网络", tags: ["HTTP"] }));
    const [topic] = await withUser(u, (tx) => listTopics(tx));
    await withUser(u, (tx) => updateTaxonomy(tx, "topic", topic.id, { name: "网络", color: "teal", description: "" }));
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    const view = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    expect(view.items[0]).toMatchObject({ topicColor: "teal", tags: [expect.objectContaining({ name: "HTTP" })] });

    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["judge"] })));
    await withUser(u, (tx) => submitExam(tx, u, examId));
    const exam = await withUser(u, (tx) => getExamView(tx, u, examId));
    expect(exam?.status).toBe("submitted");
    expect(exam!.items[0]).toMatchObject({ topicColor: "teal", tags: [expect.objectContaining({ name: "HTTP" })] });
  });
});
