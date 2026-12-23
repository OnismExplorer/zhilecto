import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createKnowledge, getKnowledge, listKnowledge, setKnowledgeArchived, updateKnowledge } from "@/features/knowledge/service";
import { parseKnowledgeFilters } from "@/features/knowledge/filters";
import { createBank, saveBankQuestion, subscribe, syncSubscription } from "@/features/banks/service";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { bulkUpdate } from "@/features/library/bulk";
import { createQuestion, getQuestion, listQuestions, setArchived, updateQuestion } from "@/features/questions/service";
import { buildDailyQueue } from "@/features/practice/service";
import { recordQuestionRating } from "@/features/review/service";
import { emptyTrash, listTrash, moveToTrash, purgeExpiredTrash, purgeTrash, restoreFromTrash, trashCounts } from "@/features/trash/service";
import { TRASH_DAYS, trashDaysLeft } from "@/lib/trash";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const add = (u: string, extra: Partial<typeof QUESTION> & { externalId?: string | null } = {}) => withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, ...extra } as typeof QUESTION));
const total = (u: string, status: "active" | "archived" = "active") => withUser(u, async (tx) => (await listQuestions(tx, parseQuestionFilters({ status }))).total);
const later = (days: number) => new Date(Date.now() + days * 86400_000);

describe("the trash", () => {
  it("takes a question out of every list and puts it back as it was", async () => {
    const u = await createUser();
    const { id: kid } = await withUser(u, (tx) => createKnowledge(tx, u, KNOWLEDGE));
    const { id } = await add(u, { knowledgeIds: [kid] });
    await withUser(u, (tx) => recordQuestionRating(tx, u, { questionId: id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0, source: "practice" }));
    const before = await withUser(u, (tx) => getQuestion(tx, id));
    expect(await withUser(u, (tx) => moveToTrash(tx, "question", [id]))).toBe(1);

    expect([await total(u), await total(u, "archived")]).toEqual([0, 0]);
    expect((await withUser(u, (tx) => getKnowledge(tx, kid)))!.questions).toEqual([]);
    expect(await withUser(u, trashCounts)).toEqual({ question: 1, knowledge: 0 });
    expect(await withUser(u, (tx) => listTrash(tx, "question", 1, 20))).toMatchObject([{ id, title: QUESTION.prompt, topicName: "计算机网络" }]);
    // Neither 恢复 of the archive nor a bulk change reaches into the trash.
    await withUser(u, (tx) => setArchived(tx, id, false));
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", [id], { op: "unarchive" }))).toBe(0);
    expect(await total(u)).toBe(0);
    // Saving the knowledge item (whose form no longer shows the link) keeps the link.
    const k = (await withUser(u, (tx) => getKnowledge(tx, kid)))!;
    await withUser(u, (tx) => updateKnowledge(tx, u, kid, k.version, { ...KNOWLEDGE, title: "改名" }));

    expect(await withUser(u, (tx) => restoreFromTrash(tx, "question", [id]))).toBe(1);
    const after = await withUser(u, (tx) => getQuestion(tx, id));
    expect(after).toMatchObject({ archivedAt: null, deletedAt: null, review: before!.review, tags: before!.tags });
    expect(after!.knowledge.map((x) => x.id)).toEqual([kid]);
    expect(await total(u)).toBe(1);
  });

  it("returns an archived item to the archive", async () => {
    const u = await createUser();
    const { id } = await withUser(u, (tx) => createKnowledge(tx, u, KNOWLEDGE));
    const { id: other } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "在用" }));
    await withUser(u, (tx) => setKnowledgeArchived(tx, id, true));
    await new Promise((r) => setTimeout(r, 5));
    await withUser(u, (tx) => moveToTrash(tx, "knowledge", [id, other]));
    await withUser(u, (tx) => restoreFromTrash(tx, "knowledge", [id, other]));
    const list = (status: "active" | "archived") => withUser(u, async (tx) => (await listKnowledge(tx, parseKnowledgeFilters({ status }))).items.map((i) => i.id));
    expect(await list("archived")).toEqual([id]);
    expect(await list("active")).toEqual([other]);
  });

  it("deletes for good only what is in the trash, and only one's own", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const { id } = await add(alice);
    const { id: kept } = await add(alice, { prompt: "保留" });
    expect(await withUser(bob, (tx) => moveToTrash(tx, "question", [id]))).toBe(0);
    expect(await withUser(alice, (tx) => purgeTrash(tx, "question", [id]))).toBe(0);
    await withUser(alice, (tx) => moveToTrash(tx, "question", [id]));
    expect(await withUser(bob, (tx) => purgeTrash(tx, "question", [id]))).toBe(0);
    expect(await withUser(bob, (tx) => restoreFromTrash(tx, "question", [id]))).toBe(0);
    expect(await withUser(alice, emptyTrash)).toBe(1);
    expect(await withUser(alice, (tx) => getQuestion(tx, id))).toBeNull();
    expect(await withUser(alice, (tx) => getQuestion(tx, kept))).not.toBeNull();
  });

  it("empties itself after the time is up, for every account", async () => {
    const a = await createUser();
    const b = await createUser();
    const { id } = await add(a);
    const { id: kid } = await withUser(b, (tx) => createKnowledge(tx, b, KNOWLEDGE));
    await add(b);
    await withUser(a, (tx) => moveToTrash(tx, "question", [id]));
    await withUser(b, (tx) => moveToTrash(tx, "knowledge", [kid]));
    expect(await purgeExpiredTrash(later(TRASH_DAYS - 1))).toBe(0);
    expect(await purgeExpiredTrash(later(TRASH_DAYS + 1))).toBe(2);
    expect(await withUser(a, (tx) => getQuestion(tx, id))).toBeNull();
    expect(await total(b)).toBe(1);
    expect(trashDaysLeft(new Date(), new Date())).toBe(TRASH_DAYS);
    expect(trashDaysLeft(new Date(), later(40))).toBe(1);
  });

  it("gives up its external id, and is not practised", async () => {
    const u = await createUser();
    const { id } = await add(u, { externalId: "net-1" as never });
    await withUser(u, (tx) => moveToTrash(tx, "question", [id]));
    expect(await withUser(u, (tx) => buildDailyQueue(tx, u, 10))).toEqual([]);
    const { id: again } = await add(u, { externalId: "net-1" as never, prompt: "新的" });
    await withUser(u, (tx) => restoreFromTrash(tx, "question", [id]));
    expect((await withUser(u, (tx) => getQuestion(tx, id)))!.externalId).toBeNull();
    const q = (await withUser(u, (tx) => getQuestion(tx, again)))!;
    await withUser(u, (tx) => updateQuestion(tx, u, again, q.version, { ...QUESTION, externalId: "net-1" as never }));
    expect((await withUser(u, (tx) => getQuestion(tx, again)))!.externalId).toBe("net-1");
  });

  it("does not bring a deleted bank question back when syncing, until subscribed to anew", async () => {
    const owner = await createUser("owner");
    const { id: bank } = await withUser(owner, (tx) => createBank(tx, owner, { name: "库", description: "" }));
    const item = { type: "essay" as const, options: null, answerKey: null, prompt: "一", keyPointsMd: "", answerMd: "答", pitfallsMd: "", difficulty: "medium" as const, topicName: "", tagNames: [] };
    await withUser(owner, (tx) => saveBankQuestion(tx, bank, item));
    await withUser(owner, (tx) => saveBankQuestion(tx, bank, { ...item, prompt: "二" }));
    await subscribe(owner, { bankId: bank });
    const ids = await withUser(owner, async (tx) => (await listQuestions(tx, parseQuestionFilters({}))).items.map((i) => i.id));
    expect(ids).toHaveLength(2);
    await withUser(owner, (tx) => moveToTrash(tx, "question", [ids[0]]));
    const sync = () => withUser(owner, (tx) => syncSubscription(tx, owner, bank));
    expect(await sync()).toMatchObject({ created: 0, unchanged: 2 });
    await withUser(owner, emptyTrash);
    expect(await sync()).toMatchObject({ created: 0 });
    expect(await total(owner)).toBe(1);
    await withUser(owner, (tx) => tx`DELETE FROM bank_subscriptions WHERE ${tx.owner()}`);
    await subscribe(owner, { bankId: bank });
    expect(await total(owner)).toBe(2);
  });

  it("is part of a backup, and comes back as trash with its full time", async () => {
    const a = await createUser();
    const { id } = await add(a);
    await add(a, { prompt: "在用" });
    await withUser(a, (tx) => moveToTrash(tx, "question", [id]));
    const json = await exportBackup(a);
    const b = await createUser();
    await withUser(b, (tx) => commitRestore(tx, b, json, randomUUID()));
    expect(await total(b)).toBe(1);
    expect(await withUser(b, trashCounts)).toEqual({ question: 1, knowledge: 0 });
    const [t] = await withUser(b, (tx) => listTrash(tx, "question", 1, 20));
    await withUser(b, (tx) => restoreFromTrash(tx, "question", [t.id]));
    expect(await total(b)).toBe(2);
  });
});
