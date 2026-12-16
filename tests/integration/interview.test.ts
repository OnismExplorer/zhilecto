import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import {
  addFollowup,
  answerFollowup,
  deleteInterview,
  finishInterview,
  followupContext,
  getInterview,
  rateAnswer,
  saveAnswer,
  setFollowupFeedback,
  skipAnswer,
  startInterview,
} from "@/features/interview/service";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

// Minimal WebM (EBML header) — enough for content sniffing as audio/webm.
const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2]);

describe("mock interviews", () => {
  it("records answers with audio, rates after finishing into the review history, deletes recordings", async () => {
    const u = await createUser();
    await withUser(u, async (tx) => {
      for (const p of ["一", "二", "三"]) await createQuestion(tx, u, { ...QUESTION, prompt: `面试题${p}` });
    });
    const s = await withUser(u, (tx) => startInterview(tx, u, { title: "", mode: "voice", count: 2, secondsPerQuestion: 120, topics: [], plans: [], starred: false, aiFollowups: false }));
    let iv = (await withUser(u, (tx) => getInterview(tx, s.id)))!;
    expect(iv.answers).toHaveLength(2);
    const [a1, a2] = iv.answers;
    await withUser(u, (tx) => saveAnswer(tx, u, { sessionId: s.id, answerId: a1.id, transcript: "我的回答", durationMs: 5000, audio: webm }));
    await withUser(u, (tx) => skipAnswer(tx, s.id, a2.id));
    // Rating is only possible after the interview ends.
    await expect(withUser(u, (tx) => rateAnswer(tx, u, { answerId: a1.id, rating: "good", requestId: randomUUID() }))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => finishInterview(tx, s.id));
    await expect(
      withUser(u, (tx) => saveAnswer(tx, u, { sessionId: s.id, answerId: a2.id, transcript: "x", durationMs: null, audio: null })),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    iv = (await withUser(u, (tx) => getInterview(tx, s.id)))!;
    expect(iv.answers[0]).toMatchObject({ status: "answered", transcript: "我的回答", durationMs: 5000 });
    expect(iv.answers[0].audioAttachmentId).toBeTruthy();
    expect(iv.answers[1].status).toBe("skipped");

    const first = await withUser(u, (tx) => rateAnswer(tx, u, { answerId: a1.id, rating: "hard", requestId: randomUUID() }));
    expect(first).toEqual({ rating: "hard", replayed: false });
    expect(await withUser(u, (tx) => rateAnswer(tx, u, { answerId: a1.id, rating: "good", requestId: randomUUID() }))).toEqual({ rating: "hard", replayed: true });
    const logs = await withUser(u, (tx) => tx<{ source: string }[]>`SELECT source FROM review_logs WHERE ${tx.owner()}`);
    expect(logs).toEqual([{ source: "interview" }]);

    const other = await createUser("other");
    expect(await withUser(other, (tx) => getInterview(tx, s.id))).toBeNull();

    await withUser(u, (tx) => deleteInterview(tx, s.id));
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM attachments WHERE ${tx.owner()}`);
    expect(n).toBe(0);
  });
});

describe("AI follow-ups in mock interviews", () => {
  const START = { title: "", mode: "text" as const, count: 1, secondsPerQuestion: null, topics: [], plans: [], starred: false };

  it("keeps up to two follow-ups per answer, one open at a time, and the summary", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    const off = await withUser(u, (tx) => startInterview(tx, u, { ...START, aiFollowups: false }));
    const [offAnswer] = (await withUser(u, (tx) => getInterview(tx, off.id)))!.answers;
    await withUser(u, (tx) => saveAnswer(tx, u, { sessionId: off.id, answerId: offAnswer.id, transcript: "回答", durationMs: 1000, audio: null }));
    await expect(withUser(u, (tx) => followupContext(tx, off.id, offAnswer.id))).rejects.toMatchObject({ code: "CONFLICT" });

    const s = await withUser(u, (tx) => startInterview(tx, u, { ...START, aiFollowups: true }));
    const [a] = (await withUser(u, (tx) => getInterview(tx, s.id)))!.answers;
    // Not before the question itself is answered.
    await expect(withUser(u, (tx) => followupContext(tx, s.id, a.id))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => saveAnswer(tx, u, { sessionId: s.id, answerId: a.id, transcript: "强缓存不发请求", durationMs: 1000, audio: null }));

    await withUser(u, (tx) => addFollowup(tx, s.id, a.id, { prompt: "追问一", remark: "点评一" }));
    // One open at a time: a second ask while the first is open changes nothing.
    expect(await withUser(u, (tx) => addFollowup(tx, s.id, a.id, { prompt: "多余", remark: "" }))).toHaveLength(1);
    await withUser(u, (tx) => answerFollowup(tx, s.id, a.id, "回答一"));
    await withUser(u, (tx) => addFollowup(tx, s.id, a.id, { prompt: "追问二", remark: "点评二" }));
    await withUser(u, (tx) => answerFollowup(tx, s.id, a.id, null));
    // Two at most.
    expect(await withUser(u, (tx) => addFollowup(tx, s.id, a.id, { prompt: "追问三", remark: "" }))).toHaveLength(2);
    await expect(withUser(u, (tx) => answerFollowup(tx, s.id, a.id, "无处可答"))).rejects.toMatchObject({ code: "CONFLICT" });
    const feedback = { summary: "总结", strengths: ["结论清楚"], gaps: ["缺 304"], suggested: "hard" as const };
    await withUser(u, (tx) => setFollowupFeedback(tx, a.id, feedback));

    const [done] = (await withUser(u, (tx) => getInterview(tx, s.id)))!.answers;
    expect(done.followups).toEqual([
      { prompt: "追问一", remark: "点评一", answer: "回答一", status: "answered" },
      { prompt: "追问二", remark: "点评二", answer: "", status: "skipped" },
    ]);
    expect(done.aiFeedback).toEqual(feedback);

    // Finished interviews keep their follow-ups through a backup.
    await withUser(u, (tx) => finishInterview(tx, s.id));
    const raw = await exportBackup(u);
    const c = await createUser("c");
    await withUser(c, (tx) => commitRestore(tx, c, raw, randomUUID()));
    const rows = await withUser(c, (tx) => tx<{ followups: unknown[]; aiFeedback: unknown }[]>`SELECT followups, ai_feedback FROM interview_answers WHERE ${tx.owner()}`);
    expect(rows.find((r) => r.followups.length === 2)).toMatchObject({ aiFeedback: feedback });
  });
});
