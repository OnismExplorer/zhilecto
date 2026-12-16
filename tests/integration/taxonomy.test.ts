import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createQuestion, getQuestion, setArchived } from "@/features/questions/service";
import { createKnowledge, getKnowledge, listKnowledge } from "@/features/knowledge/service";
import { buildDailyQueue, createSession, openSessionView, rateItem } from "@/features/practice/service";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { createTaxonomy, getTaxonomyDetail, listTags, listTopics, updateTaxonomy } from "@/features/taxonomy/service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("topic and tag settings", () => {
  it("auto-creates from content, then keeps colour and description; names stay unique", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "网络", tags: ["HTTP", "缓存"] }));
    const [topic] = await withUser(u, (tx) => listTopics(tx));
    expect(topic).toMatchObject({ name: "网络", color: null, description: "", questionCount: 1 });
    await withUser(u, (tx) => updateTaxonomy(tx, "topic", topic.id, { name: "计算机网络", color: "blue", description: "TCP/IP 与 HTTP" }));
    const tags = await withUser(u, (tx) => listTags(tx));
    const http = tags.find((t) => t.name === "HTTP")!;
    await withUser(u, (tx) => updateTaxonomy(tx, "tag", http.id, { name: "HTTP", color: "amber", description: "" }));
    const detail = (await withUser(u, (tx) => getQuestion(tx, q.id)))!;
    expect(detail).toMatchObject({ topicName: "计算机网络", topicColor: "blue" });
    expect(detail.tags.find((t) => t.name === "HTTP")).toMatchObject({ color: "amber" });
    // Renaming onto another tag's name (any case) is a conflict that names the existing one.
    const cache = tags.find((t) => t.name === "缓存")!;
    await expect(withUser(u, (tx) => updateTaxonomy(tx, "tag", cache.id, { name: "http", color: null, description: "" }))).rejects.toMatchObject({ code: "CONFLICT", extra: { existingId: http.id } });
    await expect(withUser(u, (tx) => createTaxonomy(tx, u, "topic", { name: "计算机网络", color: null, description: "" }))).rejects.toMatchObject({ code: "CONFLICT" });
    // Content saved with the existing name reuses it, settings intact.
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "计算机网络", tags: ["http"] }));
    expect(await withUser(u, (tx) => listTopics(tx))).toEqual([expect.objectContaining({ name: "计算机网络", color: "blue", description: "TCP/IP 与 HTTP", questionCount: 2 })]);
    // Another account sees and changes nothing.
    const other = await createUser("other");
    await expect(withUser(other, (tx) => updateTaxonomy(tx, "topic", topic.id, { name: "x", color: null, description: "" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await withUser(other, (tx) => getTaxonomyDetail(tx, "topic", topic.id))).toBeNull();
  });

  it("lists a topic's or tag's active questions and knowledge with their mastery", async () => {
    const u = await createUser();
    const ids: string[] = [];
    for (const prompt of ["一", "二", "三"]) ids.push((await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt, topic: "网络", tags: ["HTTP"] }))).id);
    await withUser(u, (tx) => setArchived(tx, ids[2], true));
    const k = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, topic: "网络", tags: ["HTTP"] }));
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "别的", topic: "", tags: [] }));
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 5), {}));
    const item = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items.find((i) => i.questionId === ids[0])!;
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: item.id, rating: "hard", requestId: randomUUID(), expectedStateVersion: 0 }));
    const [topic] = await withUser(u, (tx) => listTopics(tx));
    const [tag] = await withUser(u, (tx) => listTags(tx));
    expect(tag).toMatchObject({ name: "HTTP", questionCount: 2, knowledgeCount: 1 });
    for (const [kind, id] of [["topic", topic.id], ["tag", tag.id]] as const) {
      const d = (await withUser(u, (tx) => getTaxonomyDetail(tx, kind, id)))!;
      expect(d).toMatchObject({ kind, questionCount: 2, knowledgeCount: 1, mastery: { hard: 1, new: 1, good: 0, again: 0 } });
      expect(d.questions.map((q) => q.id).sort()).toEqual(ids.slice(0, 2).sort());
      expect(d.knowledge.map((x) => x.id)).toEqual([k.id]);
    }
    // The knowledge list filters by tag, as the tag page links to it.
    const byTag = await withUser(u, (tx) => listKnowledge(tx, { tag: tag.id, status: "active", page: 1 }));
    expect(byTag.items.map((x) => x.id)).toEqual([k.id]);
    expect((await withUser(u, (tx) => getKnowledge(tx, k.id)))!.tags).toEqual([expect.objectContaining({ name: "HTTP", color: null })]);
  });

  it("backs up and restores colours and descriptions; older backups restore without them", async () => {
    const a = await createUser("a");
    await withUser(a, (tx) => createQuestion(tx, a, { ...QUESTION, topic: "网络", tags: ["HTTP"] }));
    const [topic] = await withUser(a, (tx) => listTopics(tx));
    const [tag] = await withUser(a, (tx) => listTags(tx));
    await withUser(a, async (tx) => {
      await updateTaxonomy(tx, "topic", topic.id, { name: "网络", color: "teal", description: "说明" });
      await updateTaxonomy(tx, "tag", tag.id, { name: "HTTP", color: "pink", description: "协议" });
    });
    const raw = await exportBackup(a);
    const b = await createUser("b");
    await withUser(b, (tx) => commitRestore(tx, b, raw, randomUUID()));
    expect(await withUser(b, (tx) => listTopics(tx))).toEqual([expect.objectContaining({ name: "网络", color: "teal", description: "说明" })]);
    expect(await withUser(b, (tx) => listTags(tx))).toEqual([expect.objectContaining({ name: "HTTP", color: "pink", description: "协议" })]);
    const old = JSON.parse(raw);
    for (const t of [...old.topics, ...old.tags]) {
      delete t.color;
      delete t.description;
    }
    const c = await createUser("c");
    await withUser(c, (tx) => commitRestore(tx, c, JSON.stringify(old), randomUUID()));
    expect(await withUser(c, (tx) => listTopics(tx))).toEqual([expect.objectContaining({ name: "网络", color: null, description: "" })]);
  });
});
