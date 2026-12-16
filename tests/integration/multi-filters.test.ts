import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion, listQuestions, setQuestionStarred } from "@/features/questions/service";
import { parseQuestionFilters, questionFilterQuery } from "@/features/questions/filters";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { practicePoolSize } from "@/features/practice/service";
import { storedPresets } from "@/features/practice/practice-config";
import { issuePack, packRequest } from "@/features/offline/service";
import { startInterview } from "@/features/interview/service";
import { signUpWithEmail } from "@/features/auth/signup";
import { deploymentMode, saveDeploymentMode } from "@/features/system/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

/** Three questions: 网络 + HTTP, 数据库 + SQL, and one with no topic (starred). */
async function library(u: string) {
  return withUser(u, async (tx) => {
    const net = await createQuestion(tx, u, { ...QUESTION, prompt: "网络题", topic: "计算机网络", tags: ["HTTP"] });
    const db = await createQuestion(tx, u, { ...QUESTION, prompt: "数据库题", topic: "数据库", tags: ["SQL"] });
    const loose = await createQuestion(tx, u, { ...QUESTION, prompt: "未分类题", topic: "", tags: [] });
    await setQuestionStarred(tx, loose.id, true);
    const topics = await listTopics(tx);
    const tags = await listTags(tx);
    const id = (list: { id: string; name: string }[], name: string) => list.find((t) => t.name === name)!.id;
    return { net, db, loose, netTopic: id(topics, "计算机网络"), dbTopic: id(topics, "数据库"), http: id(tags, "HTTP"), sql: id(tags, "SQL") };
  });
}

describe("filters with several values", () => {
  it("reads comma lists from the URL, drops unknown entries and writes them back", () => {
    const a = "6a3f0b7e-5f0e-4b5e-9f7e-0c2c1b7d8e11";
    const f = parseQuestionFilters({ topic: `${a},none,bogus`, tag: "nope", mastery: "due,good,meh" });
    expect(f.topic).toEqual([a, "none"]);
    expect(f.tag).toBeUndefined();
    expect(f.mastery).toEqual(["due", "good"]);
    expect(questionFilterQuery(f)).toBe(`?topic=${a}%2Cnone&mastery=due%2Cgood`);
    // A single id, as older links carry, still works.
    expect(parseQuestionFilters({ topic: a }).topic).toEqual([a]);
  });

  it("matches any of the chosen topics (with 未分类), tags and mastery states in the question list", async () => {
    const u = await createUser();
    const l = await library(u);
    const prompts = async (params: Record<string, string>) =>
      (await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters(params)))).items.map((q) => q.prompt).sort();
    expect(await prompts({ topic: `${l.netTopic},${l.dbTopic}` })).toEqual(["数据库题", "网络题"]);
    expect(await prompts({ topic: `${l.netTopic},none` })).toEqual(["未分类题", "网络题"]);
    expect(await prompts({ tag: `${l.http},${l.sql}` })).toEqual(["数据库题", "网络题"]);
    expect(await prompts({ tag: l.http, topic: l.dbTopic })).toEqual([]);
    expect(await prompts({ mastery: "new,good" })).toHaveLength(3);
  });

  it("free practice draws from any of the chosen tags and topics; old presets with one topic still load", async () => {
    const u = await createUser();
    const l = await library(u);
    const pool = (f: Parameters<typeof practicePoolSize>[1]) => withUser(u, (tx) => practicePoolSize(tx, f));
    expect(await pool({ tagIds: [l.http, l.sql] })).toBe(2);
    expect(await pool({ topicIds: [l.netTopic] })).toBe(1);
    expect(await pool({ topicIds: [l.netTopic, l.dbTopic], tagIds: [l.sql] })).toBe(1);
    const [preset] = storedPresets.parse([{ id: "0b5f0d0e-1b8e-4c1e-9a64-7a3d0f6c2b10", name: "旧组合", config: { topicId: l.netTopic, tagId: l.http, count: 5, order: "weak" } }]);
    expect(preset.config).toMatchObject({ topicIds: [l.netTopic], tagIds: [l.http] });
  });

  it("offline packs take several topics and scopes; a request from an older page still works", async () => {
    const u = await createUser();
    const l = await library(u);
    const ids = async (req: unknown) => (await withUser(u, (tx) => issuePack(tx, u, packRequest.parse(req)))).questions.map((q) => q.id).sort();
    expect(await ids({ topics: [l.netTopic, l.dbTopic], scope: [] })).toEqual([l.net.id, l.db.id].sort());
    expect(await ids({ scope: ["starred"] })).toEqual([l.loose.id]);
    expect(await ids({ mode: "all", topic: l.dbTopic })).toEqual([l.db.id]);
    const pack = await withUser(u, (tx) => issuePack(tx, u, packRequest.parse({ topics: [l.netTopic, l.dbTopic], scope: ["due", "starred"] })));
    expect(pack.name).toBe("数据库、计算机网络 · 到期与新题、收藏");
  });

  it("a mock interview draws from any of the chosen topics", async () => {
    const u = await createUser();
    const l = await library(u);
    const s = await withUser(u, (tx) => startInterview(tx, u, { title: "", mode: "text", count: 5, secondsPerQuestion: null, topics: [l.netTopic, l.dbTopic], plans: [], starred: false, aiFollowups: false }));
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM interview_answers WHERE ${tx.owner()} AND session_id = ${s.id}`);
    expect(Number(n)).toBe(2);
  });
});

describe("public sign-up", () => {
  it("is refused on a private deployment, creates one account per email on a public system", async () => {
    const admin = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
    expect(await deploymentMode()).toBe("private");
    await expect(signUpWithEmail({ email: "new@zhilecto.test", password: "signup-pass-123", name: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await saveDeploymentMode(admin, "public");
    try {
      const id = await signUpWithEmail({ email: " New@Zhilecto.test ", password: "signup-pass-123", name: " 新同学 " });
      expect(id).toEqual(expect.any(String));
      const [row] = await withAdmin((tx) => tx<{ email: string; displayName: string; hasPassword: boolean }[]>`SELECT email, display_name, password_hash IS NOT NULL AS has_password FROM users WHERE id = ${id}`);
      expect(row).toMatchObject({ email: "new@zhilecto.test", displayName: "新同学", hasPassword: true });
      expect(await signUpWithEmail({ email: "NEW@zhilecto.test", password: "another-pass-123", name: "" })).toBeNull();
      // Signing up never makes anyone an administrator.
      const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM system_administrators WHERE user_id = ${id}`);
      expect(Number(n)).toBe(0);
    } finally {
      await saveDeploymentMode(admin, "private");
    }
  });
});
