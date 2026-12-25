import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { createJob, deleteJob, jobInput } from "@/features/jobs/service";
import { answerTurn, askTurn, deleteResume, deleteTalk, draftTalk, finishTalk, getResume, getTalk, listResumes, listTalks, resumeInput, saveResume, setProjects, startTalk, talkContext, talkDraft, talkInput } from "@/features/resume/service";
import type { TalkReport } from "@/features/resume/shared";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
const CONTENT = `林晓 13800138000 lin@example.com\n\n## 项目经历\n\n商品详情页性能优化：负责首屏优化，首屏时间降低 40%。`;
const PROJECT = { name: "商品详情页性能优化", summary: "首屏优化", detail: "负责首屏优化，联系 lin@example.com" };
const REPORT: TalkReport = { summary: "不错", strengths: ["清楚"], gaps: [], risks: [], answers: [{ n: 1, points: "- 职责", answer: "我负责首屏。" }] };
const run = withUser;
const add = async (u: string) => {
  const { id } = await run(u, (tx) => saveResume(tx, u, null, resumeInput.parse({ name: "前端简历", content: CONTENT })));
  await run(u, (tx) => setProjects(tx, id, CONTENT, [PROJECT]));
  return id;
};
const start = (u: string, input: object) => run(u, (tx) => startTalk(tx, u, talkInput.parse(input)));
const ask = (u: string, id: string, question: string, dig = false) => run(u, (tx) => askTurn(tx, id, { question, dig, remark: "嗯" }));

describe("简历深挖", () => {
  it("keeps résumés and reads their projects again only when the text changed", async () => {
    const u = await createUser();
    const id = await add(u);
    expect(await run(u, (tx) => saveResume(tx, u, id, { name: "改名", content: CONTENT }))).toEqual({ id, read: false });
    expect(await run(u, (tx) => saveResume(tx, u, id, { name: "改名", content: `${CONTENT}\n更多` }))).toEqual({ id, read: true });
    // Projects found for the text before are not put on the new one.
    await run(u, (tx) => setProjects(tx, id, CONTENT, []));
    expect(await run(u, (tx) => getResume(tx, id))).toMatchObject({ name: "改名", projects: [PROJECT] });
    expect(() => resumeInput.parse({ name: "x", content: "太短" })).toThrow();
    const other = await createUser("other");
    expect(await run(other, (tx) => listResumes(tx))).toEqual([]);
    await expect(run(other, (tx) => saveResume(tx, other, id, { name: "偷", content: CONTENT }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("holds a conversation, sums it up and keeps its questions as a draft", async () => {
    const u = await createUser();
    const resumeId = await add(u);
    const job = await run(u, (tx) => createJob(tx, u, jobInput.parse({ company: "星河科技", role: "前端", jd: "熟悉 React" }), "Asia/Shanghai"));
    const { id } = await start(u, { resumeId, project: 0, jobId: job.id, depth: 5 });
    const ctx = await run(u, (tx) => talkContext(tx, id));
    expect(ctx).toMatchObject({ title: PROJECT.name, jobRole: "前端", jd: "熟悉 React", turns: [] });
    expect(ctx.material).toContain("［邮箱］");

    expect(await ask(u, id, "你负责什么？", true)).toMatchObject([{ prompt: "你负责什么？", dig: false, remark: "", status: "pending" }]);
    // One question at a time.
    expect(await ask(u, id, "又一个")).toHaveLength(1);
    await run(u, (tx) => answerTurn(tx, id, 0, " 首屏优化 "));
    // Sent again: the first answer stays.
    expect((await run(u, (tx) => answerTurn(tx, id, 0, "别的")))[0]).toMatchObject({ answer: "首屏优化", status: "answered" });
    await ask(u, id, "怎么测的？", true);
    expect((await run(u, (tx) => answerTurn(tx, id, 1, null)))[1]).toMatchObject({ dig: true, remark: "嗯", status: "skipped" });
    await ask(u, id, "还没回答的");
    await run(u, (tx) => finishTalk(tx, id, REPORT));
    const talk = (await run(u, (tx) => getTalk(tx, id)))!;
    expect(talk).toMatchObject({ status: "completed", report: { summary: "不错" } });
    expect(talk.turns).toHaveLength(2);
    await expect(run(u, (tx) => answerTurn(tx, id, 0, "x"))).rejects.toMatchObject({ code: "CONFLICT" });

    expect((await run(u, (tx) => talkDraft(tx, talk))).state).toBe("none");
    await run(u, (tx) => draftTalk(tx, u, id));
    await run(u, (tx) => draftTalk(tx, u, id));
    const kept = await run(u, async (tx) => talkDraft(tx, (await getTalk(tx, id))!));
    expect(kept).toMatchObject({ state: "pending", draft: { payload: { questions: [{ prompt: "【商品详情页性能优化】你负责什么？", key_points_md: "- 职责", answer_md: "我负责首屏。", topic: "项目经历" }] } } });
    expect(await run(u, (tx) => tx`SELECT 1 FROM ai_drafts WHERE ${tx.owner()}`)).toHaveLength(1);

    // The record outlives the résumé and the application.
    await run(u, (tx) => deleteResume(tx, resumeId));
    await run(u, (tx) => deleteJob(tx, job.id));
    expect(await run(u, (tx) => getTalk(tx, id))).toMatchObject({ resumeId: null, jobId: null, title: PROJECT.name });
    await run(u, (tx) => deleteTalk(tx, id));
    expect(await run(u, (tx) => listTalks(tx))).toEqual([]);
  });

  it("stops asking at the chosen length and refuses what is not there", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const resumeId = await add(u);
    const { id } = await start(u, { resumeId, project: null, depth: 5 });
    expect((await run(u, (tx) => talkContext(tx, id))).material).not.toMatch(/13800138000|lin@/);
    for (let i = 0; i < 6; i++) {
      await ask(u, id, `问题 ${i}`);
      await run(u, (tx) => answerTurn(tx, id, i, "答"));
    }
    expect((await run(u, (tx) => getTalk(tx, id)))!.turns).toHaveLength(5);
    await expect(start(u, { resumeId, project: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(start(other, { resumeId, project: 0 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await run(other, (tx) => getTalk(tx, id))).toBeNull();
  });

  it("is part of the backup", async () => {
    const u = await createUser();
    const resumeId = await add(u);
    const { id } = await start(u, { resumeId, project: 0, depth: 5 });
    await start(u, { resumeId, project: null, depth: 8 }); // still going on: not exported
    await ask(u, id, "你负责什么？");
    await run(u, (tx) => answerTurn(tx, id, 0, "首屏"));
    await run(u, (tx) => finishTalk(tx, id, REPORT));
    await run(u, (tx) => draftTalk(tx, u, id));
    const json = await exportBackup(u);
    const v = await createUser("restored");
    await run(v, (tx) => commitRestore(tx, v, json, randomUUID()));
    const [resume] = await run(v, (tx) => listResumes(tx));
    const talks = await run(v, (tx) => listTalks(tx));
    expect(resume).toMatchObject({ name: "前端简历", projects: [PROJECT] });
    expect(talks).toHaveLength(1);
    expect(talks[0]).toMatchObject({ resumeId: resume.id, title: PROJECT.name, turns: [{ answer: "首屏" }], report: { summary: "不错", draft: null } });
  });
});
