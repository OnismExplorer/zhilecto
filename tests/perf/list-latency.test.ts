/**
 * Server-side latency of the list queries at the GOAL §12.1 data volume
 * (5,000 Chinese questions, 1,000 knowledge items, one account).
 *   npm run test:perf
 * Prints p50/p95 per query; fails if a p95 exceeds 500 ms.
 */
import { randomUUID } from "node:crypto";
import os from "node:os";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, withAdmin, withUser } from "@/lib/db";
import { listKnowledge } from "@/features/knowledge/service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { listQuestions } from "@/features/questions/service";
import { buildDailyQueue, getTodayOverview } from "@/features/practice/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { createExam, examPool } from "@/features/exams/service";
import { loadGraph } from "@/features/graph/service";
import { createUser, resetDatabase } from "../integration/helpers";

const QUESTIONS = 5000;
const KNOWLEDGE = 1000;
const RUNS = 40;
const SUBJECTS = ["缓存", "索引", "事务", "线程", "闭包", "渲染", "协议", "调度", "一致性", "限流"];

function percentile(values: number[], p: number) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

async function measure(fn: () => Promise<unknown>) {
  await fn(); // warm-up (connection, plan cache)
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    await fn();
    times.push(performance.now() - t);
  }
  return { p50: percentile(times, 50), p95: percentile(times, 95) };
}

afterAll(async () => {
  await closeDb();
});

describe("list latency at 5,000 questions / 1,000 knowledge items", () => {
  it("keeps p95 under 500 ms for paging, topic filters and search", async () => {
    await resetDatabase();
    const u = await createUser("perf");
    await withAdmin(async (tx) => {
      const topics = await tx<{ id: string }[]>`
        INSERT INTO topics ${tx.values(Array.from({ length: 20 }, (_, g) => ({ ownerId: u, name: `专题 ${g + 1}` })))} RETURNING id`;
      const tags = await tx<{ id: string }[]>`
        INSERT INTO tags ${tx.values(Array.from({ length: 60 }, (_, g) => ({ ownerId: u, name: `标签${g + 1}` })))} RETURNING id`;
      const qRows = Array.from({ length: QUESTIONS }, (_, i) => ({
        id: randomUUID(),
        ownerId: u,
        topicId: topics[i % topics.length].id,
        prompt: `第 ${i} 题：请解释${SUBJECTS[i % SUBJECTS.length]}在实际项目中的应用与常见误区，并举例说明。`,
        keyPointsMd: `- ${SUBJECTS[(i + 3) % 10]}的核心概念\n- 适用场景\n- 易错点`,
        answerMd: `## 回答\n\n${"这是一段用于性能测试的中文答案内容。".repeat(20)}\n\n\`\`\`js\nconsole.log(${i});\n\`\`\``,
        difficulty: ["easy", "medium", "hard"][i % 3],
      }));
      for (let i = 0; i < qRows.length; i += 500) await tx`INSERT INTO questions ${tx.values(qRows.slice(i, i + 500))}`;
      const qt = qRows.flatMap((q, i) => [0, 1].map((k) => ({ ownerId: u, questionId: q.id, tagId: tags[(i + k * 7) % tags.length].id })));
      for (let i = 0; i < qt.length; i += 1000) await tx`INSERT INTO question_tags ${tx.values(qt.slice(i, i + 1000))} ON CONFLICT DO NOTHING`;
      const rs = qRows.filter((_, i) => i % 2 === 0).map((q, i) => ({
        questionId: q.id,
        ownerId: u,
        lastRating: ["again", "hard", "good"][i % 3],
        familiarStreak: i % 4,
        reviewCount: 1 + (i % 5),
        dueAt: new Date(Date.now() + ((i % 20) - 10) * 86400_000),
      }));
      for (let i = 0; i < rs.length; i += 1000) await tx`INSERT INTO review_states ${tx.values(rs.slice(i, i + 1000))}`;
      const kRows = Array.from({ length: KNOWLEDGE }, (_, i) => ({
        ownerId: u,
        topicId: topics[i % topics.length].id,
        title: `知识点 ${i}：${SUBJECTS[i % 10]}`,
        summary: `${SUBJECTS[i % 10]}的一句话总结。`,
        bodyMd: `## 概念\n\n${"知识正文内容，用于测试搜索性能。".repeat(40)}`,
      }));
      for (let i = 0; i < kRows.length; i += 500) await tx`INSERT INTO knowledge_items ${tx.values(kRows.slice(i, i + 500))}`;
    }, u);
    await withAdmin((tx) => tx`ANALYZE`);

    const [{ id: topicId }] = await withUser(u, (tx) => tx`SELECT id FROM topics WHERE ${tx.owner()} ORDER BY name LIMIT 1`);
    const [{ id: tagId }] = await withUser(u, (tx) => tx`SELECT id FROM tags WHERE ${tx.owner()} ORDER BY name LIMIT 1`);
    const cases: Record<string, () => Promise<unknown>> = {
      "题库 第 1 页（最近更新）": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({}))),
      "题库 第 100 页": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ page: "100" }))),
      "题库 专题筛选": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ topic: topicId }))),
      "题库 标签 + 已到期 + 下次复习排序": () =>
        withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ tag: tagId, mastery: "due", sort: "due" }))),
      "题库 中文搜索（题干/答案）": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "一致性" }))),
      "题库 多关键词搜索 + 相关度排序": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "一致性 实际项目 误区" }))),
      "题库 无完全匹配时的部分匹配": () => withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "一致性 量子纠缠" }))),
      "知识库 第 1 页": () => withUser(u, (tx) => listKnowledge(tx, { status: "active", page: 1 })),
      "知识库 中文搜索": () => withUser(u, (tx) => listKnowledge(tx, { status: "active", page: 1, q: "限流" })),
      "今日概览": () => withUser(u, (tx) => getTodayOverview(tx, u)),
      "生成 10 道练习队列": () => withUser(u, (tx) => buildDailyQueue(tx, u, 10)),
      "考试 可用题目统计（专题 + 标签）": () => withUser(u, (tx) => examPool(tx, examConfigSchema.parse({ topics: [topicId], tags: [tagId] }))),
      "考试 随机组卷 20 道（写入）": () => withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ count: 20 }))),
      "知识图谱 加载（1,000 知识点 + 3,000 题）": () => withUser(u, (tx) => loadGraph(tx)),
    };
    const results: { name: string; p50: number; p95: number }[] = [];
    for (const [name, fn] of Object.entries(cases)) results.push({ name, ...(await measure(fn)) });

    const [{ version }] = await withAdmin((tx) =>
      tx.dialect === "postgres" ? tx`SELECT version() AS version` : tx`SELECT 'SQLite ' || sqlite_version() AS version`,
    );
    console.log(`\nEnvironment: ${os.cpus()[0]?.model} ×${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GiB RAM, Node ${process.version}`);
    console.log(`Database: ${String(version).split(" on ")[0]} (local, same host)`);
    console.log(`Data: ${QUESTIONS} questions, ${KNOWLEDGE} knowledge items, ${RUNS} runs each after warm-up\n`);
    console.log("| 查询 | p50 (ms) | p95 (ms) |\n| --- | ---: | ---: |");
    for (const r of results) console.log(`| ${r.name} | ${r.p50.toFixed(1)} | ${r.p95.toFixed(1)} |`);
    for (const r of results) expect(r.p95, r.name).toBeLessThan(500);
    await resetDatabase();
  });
});
