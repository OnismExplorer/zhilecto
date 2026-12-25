import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { addNode, connect, EMPTY_BOARD, rename, type Board } from "@/lib/design-board";
import type { DesignKey, Response } from "@/lib/question-types";
import { questionInput } from "@/lib/validation/schemas";
import { bankQuestionInput, createBank, listBankQuestions, saveBankQuestion } from "@/features/banks/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { createExam, examItemForAi, getExamView, rateExamItem, saveExamAnswer, submitExam } from "@/features/exams/service";
import { commitRestore, exportBackup, previewRestore } from "@/features/import-export/backup-service";
import { accuracyByType } from "@/features/insights/service";
import { answerItem, createSession, openSessionView, rateItem } from "@/features/practice/service";
import { createQuestion, getQuestion, updateQuestion } from "@/features/questions/service";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

function board(): Board {
  const screen = { x: 0, y: 0, w: 760, h: 440 };
  const a = addNode(EMPTY_BOARD, "client", screen);
  const b = addNode(a.board, "cache", screen, a.id);
  return connect(rename(b.board, b.id, "热点缓存"), a.id, b.id)!.board;
}
const input = (extra = {}) => questionInput.parse({ type: "design", prompt: "设计短链服务", keyPointsMd: "- 缓存扛热点\n- 发号器", answerKey: { board: board() }, ...extra });

describe("系统设计题", () => {
  it("is stored with its board, changed, and answered in practice without a grade", async () => {
    const u = await createUser();
    const { id } = await withUser(u, (tx) => createQuestion(tx, u, input()));
    const q = (await withUser(u, (tx) => getQuestion(tx, id)))!;
    expect(q).toMatchObject({ type: "design", options: null });
    expect((q.answerKey as DesignKey).board).toEqual(board());
    // From another type and back.
    await withUser(u, (tx) => updateQuestion(tx, u, id, q.version, questionInput.parse({ type: "essay", prompt: "设计短链服务", answerMd: "略" })));
    const essay = (await withUser(u, (tx) => getQuestion(tx, id)))!;
    await withUser(u, (tx) => updateQuestion(tx, u, id, essay.version, input({ answerKey: undefined })));
    expect((await withUser(u, (tx) => getQuestion(tx, id)))!.answerKey).toEqual({ board: null });

    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [id], {}));
    const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const response: Response = { kind: "design", board: board(), text: "先查缓存" };
    expect(await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: item.id, response }))).toMatchObject({ correct: null, score: null });
    const again = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items[0];
    expect(again).toMatchObject({ status: "pending", response });
    const rated = await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: item.id, rating: "good", requestId: randomUUID(), expectedStateVersion: item.stateVersion }));
    expect(rated).toMatchObject({ rating: "good" });
  });

  it("in an exam: the reference stays hidden, the score comes from the self-rating", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, input()));
    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["design"] })));
    const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(JSON.stringify(exam.items)).not.toContain("热点缓存");
    const response: Response = { kind: "design", board: board(), text: "" };
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: exam.items[0].id, response }));
    await withUser(u, (tx) => submitExam(tx, u, examId));
    expect((await withUser(u, (tx) => examItemForAi(tx, examId, exam.items[0].id)))!.response).toEqual(response);
    await withUser(u, (tx) => rateExamItem(tx, u, { examId, itemId: exam.items[0].id, rating: "hard" }));
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(done.items[0]).toMatchObject({ selfRating: "hard", response });
    expect(await withUser(u, (tx) => accuracyByType(tx))).toEqual([]);
  });

  it("travels in backups and shared banks", async () => {
    const [a, b] = [await createUser(), await createUser("other")];
    await withUser(a, (tx) => createQuestion(tx, a, input()));
    const { examId } = await withUser(a, (tx) => createExam(tx, a, examConfigSchema.parse({ types: ["design"] })));
    const [item] = (await withUser(a, (tx) => getExamView(tx, a, examId)))!.items;
    await withUser(a, (tx) => saveExamAnswer(tx, a, { examId, itemId: item.id, response: { kind: "design", board: board(), text: "x" } }));
    await withUser(a, (tx) => submitExam(tx, a, examId));
    const raw = await exportBackup(a);
    expect((await withUser(b, (tx) => previewRestore(tx, raw))).errors).toEqual([]);
    await withUser(b, (tx) => commitRestore(tx, b, raw, randomUUID()));
    const [row] = await withUser(b, (tx) => tx<{ type: string; answerKey: DesignKey }[]>`SELECT type, answer_key FROM questions WHERE ${tx.owner()}`);
    expect(row).toMatchObject({ type: "design", answerKey: { board: board() } });
    const [answer] = await withUser(b, (tx) => tx<{ response: Response }[]>`SELECT response FROM exam_items WHERE ${tx.owner()}`);
    expect(answer.response).toMatchObject({ kind: "design", board: board() });
    expect(bankQuestionInput.safeParse({ type: "design", prompt: "p" }).success).toBe(false);
    const bank = await withUser(a, (tx) => createBank(tx, a, { name: "系统设计", description: "" }));
    await withUser(a, (tx) => saveBankQuestion(tx, bank.id, bankQuestionInput.parse({ type: "design", prompt: "设计短链服务", keyPointsMd: "- 缓存", answerKey: { board: board() } })));
    const [shared] = await withUser(a, (tx) => listBankQuestions(tx, bank.id));
    expect(shared).toMatchObject({ type: "design", answerKey: { board: board() } });
  });
});
