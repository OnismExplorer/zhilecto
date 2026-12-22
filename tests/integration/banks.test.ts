import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { saveAttachment } from "@/features/attachments/service";
import { attachmentUrl } from "@/features/attachments/media";
import { createQuestion } from "@/features/questions/service";
import {
  bankQuestionInput,
  createBank,
  deleteBank,
  getBank,
  autoSyncOfficial,
  getSharedBank,
  joinByInvite,
  listBankQuestions,
  listBanks,
  listOfficialBanks,
  publishToBank,
  readSharedAttachment,
  removeMember,
  saveBankQuestion,
  setBankLink,
  setBankOfficial,
  subscribe,
  syncSubscription,
} from "@/features/banks/service";
import { tinyPng } from "../support/images";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const BQ = { type: "essay" as const, options: null, answerKey: null, prompt: "共享题", keyPointsMd: "", answerMd: "答案 v1", pitfallsMd: "", difficulty: "medium" as const, topicName: "网络", tagNames: ["HTTP"] };

describe("shared banks", () => {
  it("keeps question types when publishing to a bank and syncing to subscribers", async () => {
    const owner = await createUser("owner");
    const reader = await createUser("reader");
    const bank = await withUser(owner, (tx) => createBank(tx, owner, { name: "选择题库", description: "" }));
    expect(bankQuestionInput.safeParse({ ...BQ, type: "judge", answerKey: { correct: "yes" } }).success).toBe(false);
    const judge = bankQuestionInput.parse({ ...BQ, type: "judge", prompt: "HTTP 是无状态协议。", answerMd: "", answerKey: { correct: true } });
    expect(judge.answerMd).toBe("正确答案：正确");
    await withUser(owner, (tx) => saveBankQuestion(tx, bank.id, judge));
    const mine = await withUser(owner, (tx) =>
      createQuestion(tx, owner, { ...QUESTION, type: "multiple", prompt: "多选", options: [{ id: "a", md: "A" }, { id: "b", md: "B" }], answerKey: { correct: ["a", "b"] } }),
    );
    await withUser(owner, (tx) => publishToBank(tx, bank.id, [mine.id]));
    const token = (await withUser(owner, (tx) => setBankLink(tx, bank.id, "share", true)))!;
    await subscribe(reader, { token });
    const copies = await withUser(reader, (tx) => tx<{ type: string; answerKey: unknown }[]>`SELECT type, answer_key FROM questions WHERE ${tx.owner()} ORDER BY type`);
    expect(copies).toEqual([
      { type: "judge", answerKey: { correct: true } },
      { type: "multiple", answerKey: { correct: ["a", "b"] } },
    ]);
  });

  it("shares read-only by link, subscribes, syncs updates and respects local edits", async () => {
    const owner = await createUser("owner");
    const reader = await createUser("reader");
    const { id: bankId } = await withUser(owner, (tx) => createBank(tx, owner, { name: "前端面试", description: "公开" }));
    const { id: bqId } = await withUser(owner, (tx) => saveBankQuestion(tx, bankId, BQ));

    // Not shared yet: invisible to others and anonymous visitors.
    expect(await withUser(reader, (tx) => getBank(tx, bankId))).toBeNull();
    const token = (await withUser(owner, (tx) => setBankLink(tx, bankId, "share", true)))!;
    const anon = await getSharedBank(token, null);
    expect(anon).toMatchObject({ name: "前端面试", questions: [expect.objectContaining({ prompt: "共享题" })] });
    expect(await getSharedBank("x".repeat(24), null)).toBeNull();

    const sub = await subscribe(reader, { token });
    expect(sub).toMatchObject({ bankId, created: 1 });
    const banks = await withUser(reader, (tx) => listBanks(tx));
    expect(banks).toEqual([expect.objectContaining({ id: bankId, role: "viewer", subscribed: true, updatesAvailable: 0 })]);
    await expect(withUser(reader, (tx) => saveBankQuestion(tx, bankId, BQ))).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Upstream update → refreshed copy; a local edit → conflict until overwritten.
    await withUser(owner, (tx) => saveBankQuestion(tx, bankId, { ...BQ, answerMd: "答案 v2" }, { id: bqId, version: 1 }));
    expect((await withUser(reader, (tx) => listBanks(tx)))[0].updatesAvailable).toBe(1);
    expect(await withUser(reader, (tx) => syncSubscription(tx, reader, bankId))).toMatchObject({ updated: 1 });
    const [copy] = await withUser(reader, (tx) => tx<{ id: string; answerMd: string }[]>`SELECT id, answer_md FROM questions WHERE ${tx.owner()}`);
    expect(copy.answerMd).toBe("答案 v2");
    await withUser(reader, (tx) => tx`UPDATE questions SET answer_md = '我的改写', version = version + 1 WHERE ${tx.owner()} AND id = ${copy.id}`);
    await withUser(owner, (tx) => saveBankQuestion(tx, bankId, { ...BQ, answerMd: "答案 v3" }, { id: bqId, version: 2 }));
    expect(await withUser(reader, (tx) => syncSubscription(tx, reader, bankId))).toMatchObject({ updated: 0, conflicts: 1 });
    expect(await withUser(reader, (tx) => syncSubscription(tx, reader, bankId, true))).toMatchObject({ updated: 1 });

    // Turning the link off stops anonymous access; the subscriber stays a member.
    await withUser(owner, (tx) => setBankLink(tx, bankId, "share", false));
    expect(await getSharedBank(token, null)).toBeNull();
    expect((await withUser(reader, (tx) => listBankQuestions(tx, bankId))).length).toBe(1);

    // Deleting the bank keeps the subscriber's private copy.
    await withUser(owner, (tx) => deleteBank(tx, bankId));
    expect(await withUser(reader, (tx) => listBanks(tx))).toEqual([]);
    const [{ n }] = await withUser(reader, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()}`);
    expect(n).toBe(1);
  });

  it("collaborates through an invite link; images resolve for members and share viewers only", async () => {
    const owner = await createUser("owner");
    const editor = await createUser("editor");
    const stranger = await createUser("stranger");
    const { id: bankId } = await withUser(owner, (tx) => createBank(tx, owner, { name: "协作", description: "" }));
    const img = await withUser(owner, (tx) => saveAttachment(tx, owner, tinyPng(3), "图.png"));
    const { id: mine } = await withUser(owner, (tx) => createQuestion(tx, owner, { ...QUESTION, answerMd: `看图 ![](${attachmentUrl(img.id)})`, tags: ["T1"] }));
    expect(await withUser(owner, (tx) => publishToBank(tx, bankId, [mine]))).toEqual({ added: 1 });

    const invite = (await withUser(owner, (tx) => setBankLink(tx, bankId, "invite", true)))!;
    await expect(joinByInvite(editor, "y".repeat(24))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await joinByInvite(editor, invite);
    const [q] = await withUser(editor, (tx) => listBankQuestions(tx, bankId));
    expect(q.tagNames).toEqual(["T1"]);
    await withUser(editor, (tx) => saveBankQuestion(tx, bankId, { ...BQ, prompt: "编辑者改的" }, { id: q.id, version: q.version }));
    expect((await withUser(owner, (tx) => listBankQuestions(tx, bankId)))[0].prompt).toBe("编辑者改的");

    // The image is readable by a member (bank id) but not by a stranger.
    await withUser(editor, (tx) => saveBankQuestion(tx, bankId, { ...BQ, answerMd: `![](${attachmentUrl(img.id)})` }, { id: q.id, version: q.version + 1 }));
    expect(await readSharedAttachment(bankId, img.id, editor)).toMatchObject({ mime: "image/png" });
    expect(await readSharedAttachment(bankId, img.id, stranger)).toBeNull();
    const share = (await withUser(owner, (tx) => setBankLink(tx, bankId, "share", true)))!;
    expect(await readSharedAttachment(share, img.id, null)).toMatchObject({ mime: "image/png" });
    const other = await withUser(owner, (tx) => saveAttachment(tx, owner, tinyPng(4), "未引用.png"));
    expect(await readSharedAttachment(share, other.id, null)).toBeNull();

    // Members can leave; only the owner removes others.
    await expect(withUser(editor, (tx) => removeMember(tx, bankId, owner))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await withUser(owner, (tx) => removeMember(tx, bankId, editor));
    expect(await withUser(editor, (tx) => getBank(tx, bankId))).toBeNull();
  });
});

describe("official banks", () => {
  async function officialBank() {
    const admin = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
    const bank = await withUser(admin, (tx) => createBank(tx, admin, { name: "前端基础", description: "官方" }));
    const q = await withUser(admin, (tx) => saveBankQuestion(tx, bank.id, BQ));
    await withUser(admin, (tx) => setBankOfficial(tx, bank.id, { official: true, category: "前端" }));
    return { admin, bankId: bank.id, questionId: q.id };
  }

  it("is listed for everyone, readable before joining and joined without an invitation", async () => {
    const { bankId } = await officialBank();
    const user = await createUser("newcomer");
    expect(await withUser(user, (tx) => listOfficialBanks(tx))).toEqual([expect.objectContaining({ id: bankId, category: "前端", questionCount: 1, joined: false })]);
    expect(await withUser(user, (tx) => getBank(tx, bankId))).toMatchObject({ role: null, official: true });
    expect(await withUser(user, (tx) => listBankQuestions(tx, bankId))).toEqual([expect.objectContaining({ prompt: "共享题" })]);

    expect(await subscribe(user, { bankId })).toMatchObject({ bankId, created: 1 });
    expect(await withUser(user, (tx) => listOfficialBanks(tx))).toEqual([expect.objectContaining({ joined: true })]);
    await expect(withUser(user, (tx) => saveBankQuestion(tx, bankId, BQ))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not show its readers to each other", async () => {
    const { admin, bankId } = await officialBank();
    const a = await createUser("reader-a");
    const b = await createUser("reader-b");
    await subscribe(a, { bankId });
    await subscribe(b, { bankId });
    const seenByA = (await withUser(a, (tx) => getBank(tx, bankId)))!.members.map((m) => m.userId).sort();
    expect(seenByA).toEqual([admin, a].sort());
    // On PostgreSQL not even through a direct query (row level security; SQLite has none).
    if ((await withAdmin(async (tx) => tx.dialect)) === "postgres") {
      const rows = await withUser(a, (tx) => tx<{ userId: string }[]>`SELECT user_id FROM bank_members WHERE bank_id = ${bankId}`);
      expect(rows.map((r) => r.userId).sort()).toEqual([admin, a].sort());
    }
    expect((await withUser(admin, (tx) => getBank(tx, bankId)))!.members).toHaveLength(3);
  });

  it("only lets an administrator make a bank official", async () => {
    const owner = await createUser("owner");
    const bank = await withUser(owner, (tx) => createBank(tx, owner, { name: "我的题库", description: "" }));
    const dialect = await withAdmin(async (tx) => tx.dialect);
    const attempt = withUser(owner, (tx) => setBankOfficial(tx, bank.id, { official: true, category: "前端" }));
    // PostgreSQL and MySQL enforce this in the database; SQLite checks in the server action.
    if (dialect !== "sqlite") await expect(attempt).rejects.toBeDefined();
    else await attempt;
  });

  it("brings official updates into the copies of everyone who joined, without a click", async () => {
    const { admin, bankId, questionId } = await officialBank();
    const user = await createUser("learner");
    await subscribe(user, { bankId });
    expect(await withUser(user, (tx) => autoSyncOfficial(tx, user))).toEqual({ created: 0, updated: 0 });

    await withUser(admin, (tx) => saveBankQuestion(tx, bankId, { ...BQ, answerMd: "答案 v2" }, { id: questionId, version: 1 }));
    await withUser(admin, (tx) => saveBankQuestion(tx, bankId, { ...BQ, prompt: "新题" }));
    expect(await withUser(user, (tx) => autoSyncOfficial(tx, user))).toEqual({ created: 1, updated: 1 });
    const copies = await withUser(user, (tx) => tx<{ prompt: string; answerMd: string }[]>`SELECT prompt, answer_md FROM questions WHERE ${tx.owner()} ORDER BY prompt`);
    expect(copies).toEqual([
      { prompt: "共享题", answerMd: "答案 v2" },
      { prompt: "新题", answerMd: "答案 v1" },
    ]);
    // Nothing changed since: nothing to do.
    expect(await withUser(user, (tx) => autoSyncOfficial(tx, user))).toEqual({ created: 0, updated: 0 });
  });
});
