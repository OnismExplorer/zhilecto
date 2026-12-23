import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { findDuplicates, duplicateGroup, markDistinct, mergeQuestions } from "@/features/duplicates/service";
import { createKnowledge } from "@/features/knowledge/service";
import { questionNotes, saveQuestionNote } from "@/features/questions/notes";
import { createQuestion, getQuestion, listQuestions, setQuestionStarred } from "@/features/questions/service";
import { listRevisions } from "@/features/revisions/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const add = (u: string, over: Record<string, unknown>) => withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, ...over } as typeof QUESTION));

describe("重复题检查", () => {
  it("finds questions that read alike, in use and one's own, until they are marked as different", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const a = await add(u, { prompt: "什么是死锁？" });
    const b = await add(u, { prompt: "死锁是什么" });
    await add(u, { prompt: "什么是线程？" });
    await add(other, { prompt: "什么是死锁？" });
    const gone = await add(u, { prompt: "什么是死锁" });
    await withUser(u, (tx) => tx`UPDATE questions SET archived_at = ${tx.now} WHERE ${tx.owner()} AND id = ${gone.id}`);

    const found = await withUser(u, (tx) => findDuplicates(tx, "strict"));
    expect(found).toMatchObject({ total: 1, checked: 3 });
    expect(found.groups[0].items.map((i) => i.id).sort()).toEqual([a.id, b.id].sort());
    // Another account can neither mark nor open them.
    await withUser(other, (tx) => markDistinct(tx, other, [a.id, b.id]));
    expect(await withUser(other, (tx) => duplicateGroup(tx, [a.id, b.id]))).toBeNull();
    expect((await withUser(u, (tx) => findDuplicates(tx, "strict"))).total).toBe(1);
    await withUser(u, (tx) => markDistinct(tx, u, [a.id, b.id]));
    await withUser(u, (tx) => markDistinct(tx, u, [b.id, a.id]));
    expect((await withUser(u, (tx) => findDuplicates(tx, "strict"))).total).toBe(0);
  });

  it("compares choices with their options", async () => {
    const u = await createUser();
    const single = (md: string[]) => ({ type: "single", prompt: "下列说法正确的是", options: md.map((m, i) => ({ id: `o${i}`, md: m })), answerKey: { correct: "o0" } });
    await add(u, single(["volatile 保证可见性", "volatile 保证原子性"]));
    await add(u, single(["聚簇索引的叶子节点存整行数据", "二级索引不需要回表"]));
    expect((await withUser(u, (tx) => findDuplicates(tx, "loose"))).total).toBe(0);
  });

  it("merges into one: records, notes, tags and links follow, empty fields are filled, the other goes to the trash", async () => {
    const u = await createUser();
    const note = await withUser(u, (tx) => createKnowledge(tx, u, { title: "死锁", topic: "", summary: "", bodyMd: "正文", sourceUrl: null, sourceNote: null, tags: [], questionIds: [] }));
    const keep = await add(u, { prompt: "什么是死锁？", keyPointsMd: "", personalAnswerMd: "互相等待", topic: "", tags: ["并发"], knowledgeIds: [] });
    const drop = await add(u, { prompt: "死锁是什么", keyPointsMd: "四个必要条件", personalAnswerMd: "两个线程互相持有", topic: "操作系统", tags: ["锁", "并发"], knowledgeIds: [note.id] });
    const third = await add(u, { prompt: "死锁", keyPointsMd: "不会用到", tags: [] });
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    await withUser(u, async (tx) => {
      await setQuestionStarred(tx, drop.id, true);
      await saveQuestionNote(tx, u, keep.id, "我的笔记");
      await saveQuestionNote(tx, u, drop.id, "另一条笔记");
      const review = async (questionId: string, at: Date, rating: string) =>
        tx`INSERT INTO review_logs (id, owner_id, question_id, rating, reviewed_at, next_due_at, interval_seconds, familiar_streak, was_new, algorithm_version, request_id)
          VALUES (${randomUUID()}, ${u}, ${questionId}, ${rating}, ${at}, ${day(20)}, 86400, 1, ${false}, 'fixed-v1', ${randomUUID()})`;
      await review(keep.id, day(1), "hard");
      await review(drop.id, day(2), "good");
      await review(drop.id, day(5), "good");
      const state = async (questionId: string, rating: string, streak: number, count: number, last: Date, due: Date) => {
        await tx`DELETE FROM review_states WHERE ${tx.owner()} AND question_id = ${questionId}`;
        await tx`INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at, version, updated_at)
          VALUES (${questionId}, ${u}, ${rating}, ${streak}, ${count}, ${last}, ${due}, 3, ${tx.now})`;
      };
      await state(keep.id, "hard", 0, 1, day(1), day(2));
      await state(drop.id, "good", 2, 2, day(5), day(8));
      for (const [id, wrong, at, resolved] of [[drop.id, 2, day(3), null], [third.id, 1, day(4), day(6)]] as const) {
        await tx`INSERT INTO wrong_book (question_id, owner_id, wrong_count, correct_streak, last_source, added_at, last_wrong_at, resolved_at)
          VALUES (${id}, ${u}, ${wrong}, 0, 'practice', ${at}, ${at}, ${resolved})`;
      }
      // Two past practices: one with both questions in it, one with only the other.
      for (const [items, status] of [[[keep.id, drop.id], "completed"], [[drop.id], "abandoned"]] as const) {
        const session = randomUUID();
        await tx`INSERT INTO practice_sessions (id, owner_id, kind, target_count, status) VALUES (${session}, ${u}, 'custom', 2, ${status})`;
        for (const [position, questionId] of items.entries()) {
          await tx`INSERT INTO practice_session_items (id, owner_id, session_id, question_id, position, status, updated_at) VALUES (${randomUUID()}, ${u}, ${session}, ${questionId}, ${position}, 'skipped', ${day(5)})`;
        }
      }
    });

    expect(await withUser(u, (tx) => mergeQuestions(tx, u, keep.id, [drop.id, third.id, keep.id]))).toEqual({ merged: 2 });

    const q = (await withUser(u, (tx) => getQuestion(tx, keep.id)))!;
    expect(q).toMatchObject({ prompt: "什么是死锁？", keyPointsMd: "四个必要条件", personalAnswerMd: "互相等待", topicName: "操作系统" });
    expect(q.starredAt).not.toBeNull();
    expect(q.tags.map((t) => t.name).sort()).toEqual(["并发", "锁"].sort());
    expect(q.knowledge.map((k) => k.id)).toEqual([note.id]);
    const text = (await withUser(u, (tx) => questionNotes(tx, [keep.id]))).get(keep.id)!.bodyMd;
    for (const part of ["我的笔记", "另一条笔记", "两个线程互相持有"]) expect(text).toContain(part);
    // The state before is kept as a revision.
    expect((await withUser(u, (tx) => listRevisions(tx, "question", keep.id)))[0].snapshot).toMatchObject({ keyPointsMd: "" });

    const rows = await withUser(u, async (tx) => ({
      logs: await tx<{ questionId: string }[]>`SELECT question_id FROM review_logs WHERE ${tx.owner()}`,
      states: await tx<{ questionId: string; lastRating: string; reviewCount: number; familiarStreak: number; dueAt: Date; version: number }[]>`SELECT question_id, last_rating, review_count, familiar_streak, due_at, version FROM review_states WHERE ${tx.owner()}`,
      wrong: await tx<{ questionId: string; wrongCount: number; resolvedAt: Date | null; lastWrongAt: Date }[]>`SELECT question_id, wrong_count, resolved_at, last_wrong_at FROM wrong_book WHERE ${tx.owner()}`,
      items: await tx<{ questionId: string }[]>`SELECT question_id FROM practice_session_items WHERE ${tx.owner()}`,
    }));
    expect(rows.logs.map((l) => l.questionId)).toEqual([keep.id, keep.id, keep.id]);
    const state = rows.states.find((s) => s.questionId === keep.id)!;
    expect({ ...state, dueAt: new Date(state.dueAt).toISOString() }).toMatchObject({ lastRating: "good", reviewCount: 3, familiarStreak: 2, dueAt: day(8).toISOString(), version: 4 });
    expect(rows.states.some((s) => s.questionId === drop.id)).toBe(false);
    expect(rows.wrong).toHaveLength(1);
    expect(rows.wrong[0]).toMatchObject({ questionId: keep.id, wrongCount: 3, resolvedAt: null });
    expect(new Date(rows.wrong[0].lastWrongAt).toISOString()).toBe(day(4).toISOString());
    // A paper holds a question once: the one with both is left as it was.
    expect(rows.items.map((i) => i.questionId).sort()).toEqual([keep.id, keep.id, drop.id].sort());

    expect((await withUser(u, (tx) => listQuestions(tx, { status: "active", page: 1, size: 10 } as Parameters<typeof listQuestions>[1]))).total).toBe(1);
    expect((await withUser(u, (tx) => getQuestion(tx, drop.id)))!.deletedAt).not.toBeNull();
    // What is in the trash, or somebody else's, cannot be merged again.
    await expect(withUser(u, (tx) => mergeQuestions(tx, u, keep.id, [drop.id]))).rejects.toThrow("已经被删除");
    const other = await createUser("other");
    const theirs = await add(other, { prompt: "他人的题" });
    await expect(withUser(u, (tx) => mergeQuestions(tx, u, keep.id, [theirs.id]))).rejects.toThrow("已经被删除");
  });

  it("leaves past answers with the question whose options they refer to", async () => {
    const u = await createUser();
    const choice = (md: string) => ({ type: "single", prompt: "哪个正确？", options: [{ id: "a", md }, { id: "b", md: "B" }], answerKey: { correct: "a" } });
    const keep = await add(u, choice("甲"));
    const drop = await add(u, choice("乙"));
    await withUser(u, async (tx) => {
      const exam = randomUUID();
      await tx`INSERT INTO exams (id, owner_id, title, status) VALUES (${exam}, ${u}, '卷', 'submitted')`;
      await tx`INSERT INTO exam_items (id, owner_id, exam_id, question_id, position, response) VALUES (${randomUUID()}, ${u}, ${exam}, ${drop.id}, 0, ${tx.json("a")})`;
      await mergeQuestions(tx, u, keep.id, [drop.id]);
      const [item] = await tx<{ questionId: string }[]>`SELECT question_id FROM exam_items WHERE ${tx.owner()}`;
      expect(item.questionId).toBe(drop.id);
    });
  });
});
