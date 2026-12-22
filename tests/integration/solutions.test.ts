import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { bankQuestionInput, createBank, saveBankQuestion, setBankOfficial, subscribe } from "@/features/banks/service";
import { wrongBookCount } from "@/features/wrongbook/service";
import { listNotifications } from "@/features/notifications/service";
import {
  addTerms,
  decideSolution,
  giveUpForSolutions,
  moderationLog,
  moderationQueue,
  queueCount,
  reportSolution,
  setCommunity,
  solutionsView,
  submitSolution,
  voteSolution,
} from "@/features/solutions/service";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

/** An official bank with one question, an administrator, and learners who joined it. */
async function setup(learners: number) {
  const admin = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
  const bank = await withUser(admin, (tx) => createBank(tx, admin, { name: "后端基础", description: "" }));
  const data = bankQuestionInput.parse({ prompt: "Redis 为什么快？", answerMd: "内存、单线程、IO 多路复用", topicName: "Redis" });
  await withUser(admin, (tx) => saveBankQuestion(tx, bank.id, data));
  await withUser(admin, (tx) => setBankOfficial(tx, bank.id, { official: true, category: "后端" }));
  const users: { id: string; q: string }[] = [];
  for (let i = 0; i < learners; i++) {
    const id = await createUser(`u${i}`);
    await subscribe(id, { bankId: bank.id });
    const [q] = await withUser(id, (tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND origin_bank_question_id IS NOT NULL`);
    users.push({ id, q: q.id });
  }
  return { admin, users };
}

/** Reviewed once: the solutions are open to them. */
const reviewed = (u: { id: string; q: string }) =>
  withUser(u.id, (tx) => tx`
    INSERT INTO review_states (question_id, owner_id, last_rating, review_count, last_reviewed_at, due_at)
    VALUES (${u.q}, ${u.id}, 'good', 1, ${tx.now}, ${new Date(tx.now.getTime() + 86400_000)})`);

const BODY = "关键在于数据放在内存里，单线程避免了锁竞争，再加上 IO 多路复用。";
const enable = (admin: string, linkAllow = "") => withAdmin((tx) => setCommunity(tx, admin, { enabled: true, linkAllow }));

describe("题解区", () => {
  it("stays closed until turned on, and opens a question's solutions once it is done or given up", async () => {
    const { admin, users } = await setup(2);
    const [a, b] = users;
    await reviewed(a);
    expect(await solutionsView(a.id, a.q)).toMatchObject({ enabled: false, unlocked: true, count: 0, posts: [] });
    await expect(submitSolution(a.id, a.q, { bodyMd: BODY })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await enable(admin);
    await expect(submitSolution(b.id, b.q, { bodyMd: BODY })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await solutionsView(b.id, b.q)).toMatchObject({ enabled: true, unlocked: false });
    // 先看题解: the question joins the 错题本.
    await giveUpForSolutions(b.id, b.q);
    expect(await withUser(b.id, (tx) => wrongBookCount(tx))).toBe(1);
    expect(await solutionsView(b.id, b.q)).toMatchObject({ unlocked: true });

    // A question not from an official bank has no 题解区.
    const [own] = await withUser(a.id, (tx) => tx<{ id: string }[]>`
      INSERT INTO questions (owner_id, type, prompt, answer_md, created_at, updated_at) VALUES (${a.id}, 'essay', '自己的题', '答案', ${tx.now}, ${tx.now}) RETURNING id`);
    expect(await solutionsView(a.id, own.id)).toBeNull();
  });

  it("holds a first post for review, then publishes later ones; anonymous unless signed", async () => {
    const { admin, users } = await setup(2);
    const [a, b] = users;
    await enable(admin);
    await Promise.all(users.map(reviewed));

    expect(await submitSolution(a.id, a.q, { bodyMd: BODY })).toEqual({ status: "pending", masked: false });
    expect(await solutionsView(b.id, b.q)).toMatchObject({ count: 0, posts: [] });
    expect((await solutionsView(a.id, a.q))!.mine).toMatchObject({ status: "pending", author: "我" });

    const queue = await withAdmin((tx) => moderationQueue(tx, admin));
    expect(queue).toEqual([expect.objectContaining({ status: "pending", bodyMd: BODY, question: "Redis 为什么快？" })]);
    await withAdmin((tx) => decideSolution(tx, admin, queue[0].id, "publish"));
    expect((await withUser(a.id, (tx) => listNotifications(tx))).rows[0]).toMatchObject({ title: "你的题解已公开" });
    expect((await solutionsView(b.id, b.q))!.posts).toEqual([expect.objectContaining({ author: "匿名用户", bodyMd: BODY, mine: false })]);

    // From now on a's posts go out at once (signed this time: the 昵称, never the email).
    expect(await submitSolution(a.id, a.q, { bodyMd: `${BODY}（补充：持久化另说）`, anonymous: false })).toMatchObject({ status: "published" });
    expect((await solutionsView(b.id, b.q))!.posts[0].author).toBe("匿名用户");
    await withAdmin((tx) => tx`UPDATE users SET display_name = '小王' WHERE id = ${a.id}`);
    expect((await solutionsView(b.id, b.q))!.posts[0].author).toBe("小王");
    // Outsiders of the console cannot see the queue.
    await expect(withAdmin((tx) => moderationQueue(tx, b.id))).rejects.toBeTruthy();
  });

  it("refuses illegal content and contact details (logged), masks abuse, and holds the administrators' words", async () => {
    const { admin, users } = await setup(2);
    const [a, b] = users;
    await enable(admin);
    await Promise.all(users.map(reviewed));

    await expect(submitSolution(a.id, a.q, { bodyMd: "完整答案和面经，加我微信 abc12345 领取" })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "内容里有不允许发布的信息：广告引流、联系方式。请删改后再提交。",
    });
    await expect(submitSolution(a.id, a.q, { bodyMd: "详细解析见 https://some-blog.top/redis 这篇" })).rejects.toMatchObject({ message: expect.stringContaining("站外链接（some-blog.top）") });
    expect((await solutionsView(a.id, a.q))!.mine).toBeNull();
    const log = await withAdmin((tx) => moderationLog(tx, admin));
    expect(log.filter((l) => l.event === "blocked")).toHaveLength(2);
    expect(log.find((l) => l.categories.includes("contact"))).toMatchObject({ excerpt: expect.stringContaining("加我微信") });

    // An allowed site, and abuse masked.
    await enable(admin, "some-blog.top");
    expect(await submitSolution(a.id, a.q, { bodyMd: "这题傻逼都会：详见 https://some-blog.top/redis" })).toEqual({ status: "pending", masked: true });
    expect((await solutionsView(a.id, a.q))!.mine!.bodyMd).toBe("这题**都会：详见 https://some-blog.top/redis");

    await withAdmin((tx) => addTerms(tx, admin, { text: "竞品推广\n某某词", category: "ads", action: "review" }));
    const [post] = await withAdmin((tx) => moderationQueue(tx, admin));
    await withAdmin((tx) => decideSolution(tx, admin, post.id, "publish"));
    expect(await submitSolution(a.id, a.q, { bodyMd: `${BODY} 顺便竞品推广` })).toMatchObject({ status: "pending" });
    expect(await solutionsView(b.id, b.q)).toMatchObject({ count: 0 });
  });

  it("counts two kinds of praise, hides a post after three reports, and shows the same code once", async () => {
    const { admin, users } = await setup(6);
    await enable(admin);
    await Promise.all(users.map(reviewed));
    const [a, b, c, d, e, f] = users;
    const code = "def solve(nums):\n    return sorted(nums)";
    for (const [u, src] of [[a, code], [b, "def solve(nums):\n  return   sorted(nums)"], [c, ""]] as const) await submitSolution(u.id, u.q, { bodyMd: `${BODY}（${u.id.slice(0, 4)}）`, code: src, language: "python" });
    for (const p of await withAdmin((tx) => moderationQueue(tx, admin))) await withAdmin((tx) => decideSolution(tx, admin, p.id, "publish"));

    const seen = (await solutionsView(d.id, d.q))!;
    expect(seen.count).toBe(3);
    expect(seen.posts).toHaveLength(2);
    expect(seen.posts.find((p) => p.code)).toMatchObject({ sameCode: 1 });

    const target = seen.posts.find((p) => !p.code)!;
    await voteSolution(d.id, target.id, "clear", true);
    await voteSolution(e.id, target.id, "clear", true);
    await voteSolution(e.id, target.id, "clever", true);
    await voteSolution(e.id, target.id, "clever", false);
    await expect(voteSolution(c.id, target.id, "clear", true)).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await solutionsView(d.id, d.q))!.posts[0]).toMatchObject({ id: target.id, clear: 2, clever: 0, voted: { clear: true, clever: false } });

    expect(await reportSolution(d.id, target.id, "广告引流")).toEqual({ hidden: false });
    expect(await reportSolution(d.id, target.id, "广告引流")).toEqual({ hidden: false });
    await reportSolution(e.id, target.id, "辱骂攻击");
    expect(await reportSolution(f.id, target.id, "其他")).toEqual({ hidden: true });
    expect((await solutionsView(d.id, d.q))!.posts.map((p) => p.id)).not.toContain(target.id);
    expect((await solutionsView(c.id, c.q))!.mine).toMatchObject({ status: "hidden" });

    const [item] = await withAdmin((tx) => moderationQueue(tx, admin));
    expect(item.reports.map((r) => r.reason).sort()).toEqual(["其他", "广告引流", "辱骂攻击"].sort());
    await expect(withAdmin((tx) => decideSolution(tx, admin, item.id, "reject"))).rejects.toMatchObject({ code: "VALIDATION" });
    await withAdmin((tx) => decideSolution(tx, admin, item.id, "reject", "内容与题目无关"));
    expect((await solutionsView(c.id, c.q))!.mine).toMatchObject({ status: "rejected", reviewNote: "内容与题目无关" });
    // Rewritten after a take-down: reviewed again before it shows.
    expect(await submitSolution(c.id, c.q, { bodyMd: `${BODY} 重写版` })).toMatchObject({ status: "pending" });
  });

  it("puts a public post with a single report in the queue; kept public, the round of reports is cleared", async () => {
    const { admin, users } = await setup(3);
    await enable(admin);
    await Promise.all(users.map(reviewed));
    const [a, b, c] = users;
    await submitSolution(a.id, a.q, { bodyMd: BODY });
    for (const p of await withAdmin((tx) => moderationQueue(tx, admin))) await withAdmin((tx) => decideSolution(tx, admin, p.id, "publish"));
    expect(await withAdmin((tx) => queueCount(tx))).toBe(0);
    const [post] = (await solutionsView(b.id, b.q))!.posts;
    const notices = async () => (await withUser(a.id, (tx) => listNotifications(tx))).rows.length;
    const before = await notices();

    // One report: below the hiding threshold, still public, but an administrator sees it.
    expect(await reportSolution(b.id, post.id, "其他")).toEqual({ hidden: false });
    expect((await solutionsView(c.id, c.q))!.posts.map((p) => p.id)).toContain(post.id);
    expect(await withAdmin((tx) => queueCount(tx))).toBe(1);
    const [item] = await withAdmin((tx) => moderationQueue(tx, admin));
    expect(item).toMatchObject({ id: post.id, status: "published", reports: [{ reason: "其他" }] });

    // Kept public: off the queue, the reports gone, and the author not told it was "published".
    await withAdmin((tx) => decideSolution(tx, admin, item.id, "publish"));
    expect(await withAdmin((tx) => queueCount(tx))).toBe(0);
    const [row] = await withAdmin((tx) => tx<{ status: string; reportCount: number }[]>`SELECT status, report_count FROM solution_posts WHERE id = ${post.id}`);
    expect({ ...row, reportCount: Number(row.reportCount) }).toEqual({ status: "published", reportCount: 0 });
    expect(await notices()).toBe(before);
    expect((await withAdmin((tx) => moderationLog(tx, admin))).map((l) => l.event)).toContain("kept");

    // A new round: reported again, this time hidden by the administrator (the author is told why).
    await reportSolution(c.id, post.id, "广告引流");
    const [again] = await withAdmin((tx) => moderationQueue(tx, admin));
    await withAdmin((tx) => decideSolution(tx, admin, again.id, "reject", "含广告"));
    expect((await solutionsView(a.id, a.q))!.mine).toMatchObject({ status: "rejected", reviewNote: "含广告" });
    expect((await solutionsView(b.id, b.q))!.posts.map((p) => p.id)).not.toContain(post.id);
    expect(await withAdmin((tx) => queueCount(tx))).toBe(0);
  });
});
