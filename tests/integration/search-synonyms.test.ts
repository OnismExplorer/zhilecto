import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createKnowledge, listKnowledge } from "@/features/knowledge/service";
import { parseKnowledgeFilters } from "@/features/knowledge/filters";
import { buildCustomQueue } from "@/features/practice/service";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { createQuestion, listQuestions } from "@/features/questions/service";
import { addSynonyms, listSynonyms, nameMatch, planSearch, removeSynonyms } from "@/features/search/synonyms";
import { SYNONYM_LIMITS } from "@/lib/synonyms";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const add = (u: string, prompt: string, answerMd = "略") => withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt, answerMd }));
const find = async (u: string, q: string) => {
  const list = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q })));
  return { ...list, prompts: list.items.map((i) => i.prompt) };
};
const queue = (u: string, q: string) =>
  withUser(u, (tx) => {
    const { page: _p, sort: _s, ...filters } = parseQuestionFilters({ q });
    return buildCustomQueue(tx, filters, 10);
  });

describe("search synonyms", () => {
  it("finds the other language, the typed words first, and shows where", async () => {
    const u = await createUser();
    await add(u, "说说浏览器的事件循环");
    await add(u, "What is the event loop?");
    await add(u, "Node 的执行模型", "由 event loop 驱动");
    await add(u, "for 循环和 DOM 事件");
    const en = await find(u, "event loop");
    expect(en.partial).toBe(false);
    expect(en.total).toBe(3);
    expect(en.prompts[0]).toBe("What is the event loop?");
    expect(en.prompts).toContain("说说浏览器的事件循环");
    expect(en.synonyms).toEqual(["事件循环"]);
    expect(en.items.find((i) => i.prompt === "Node 的执行模型")?.match).toEqual({ label: "答案", text: "由 event loop 驱动" });
    const zh = await find(u, "事件循环");
    expect(zh.prompts[0]).toBe("说说浏览器的事件循环");
    expect(zh.total).toBe(3);
    // Custom practice picks the same questions.
    expect((await queue(u, "event loop")).sort()).toEqual(en.items.map((i) => i.id).sort());
  });

  it("still needs every other word, and falls back to some of them", async () => {
    const u = await createUser();
    await add(u, "事件循环中的微任务");
    await add(u, "事件循环是什么");
    expect((await find(u, "event loop 微任务")).prompts).toEqual(["事件循环中的微任务"]);
    const some = await find(u, "event loop 量子");
    expect(some.partial).toBe(true);
    expect(some.total).toBe(2);
    expect(await queue(u, "event loop 量子")).toHaveLength(2);
  });

  it("uses each account's own words, merging groups that share one", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await add(u, "Kubernetes 的调度器");
    await add(other, "Kubernetes 的调度器");
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "容器编排", summary: "略", bodyMd: "略" }));
    expect((await find(u, "k8s")).total).toBe(0);
    await withUser(u, (tx) => addSynonyms(tx, u, ["k8s", "Kubernetes"]));
    expect((await find(u, "k8s")).total).toBe(1);
    expect((await find(other, "k8s")).total).toBe(0);
    await withUser(u, (tx) => addSynonyms(tx, u, ["容器编排", "K8S"]));
    expect(await withUser(u, listSynonyms)).toEqual([["k8s", "Kubernetes", "容器编排"]]);
    const cards = await withUser(u, (tx) => listKnowledge(tx, parseKnowledgeFilters({ q: "k8s" })));
    expect(cards.items.map((i) => i.title)).toEqual(["容器编排"]);
    // Names of topics and tags too.
    const hits = await withUser(u, async (tx) => {
      await tx`INSERT INTO topics (owner_id, name) VALUES (${u}, '容器编排')`;
      return tx<{ name: string }[]>`SELECT name FROM topics WHERE ${tx.owner()} AND ${nameMatch(tx, "name", "k8s", await planSearch(tx, "k8s"))}`;
    });
    expect(hits.map((h) => h.name)).toEqual(["容器编排"]);
    await withUser(u, (tx) => removeSynonyms(tx, u, ["k8s", "Kubernetes", "容器编排"]));
    expect(await withUser(u, listSynonyms)).toEqual([]);
    expect((await find(u, "k8s")).total).toBe(0);
  });

  it("travels with a backup into an empty account", async () => {
    const a = await createUser("a");
    const b = await createUser("b");
    await add(a, "题目");
    await withUser(a, (tx) => addSynonyms(tx, a, ["k8s", "Kubernetes"]));
    const raw = await exportBackup(a);
    await withUser(b, (tx) => commitRestore(tx, b, raw, randomUUID()));
    expect(await withUser(b, listSynonyms)).toEqual([["k8s", "Kubernetes"]]);
  });

  it("bounds groups and words", async () => {
    const u = await createUser();
    const words = Array.from({ length: SYNONYM_LIMITS.words }, (_, i) => `w${i}`);
    await withUser(u, (tx) => addSynonyms(tx, u, words));
    await expect(withUser(u, (tx) => addSynonyms(tx, u, ["w0", "extra"]))).rejects.toMatchObject({ code: "LIMIT" });
    await withUser(u, async (tx) => {
      for (let i = 1; i < SYNONYM_LIMITS.groups; i++) await addSynonyms(tx, u, [`a${i}`, `b${i}`]);
    });
    await expect(withUser(u, (tx) => addSynonyms(tx, u, ["one", "more"]))).rejects.toMatchObject({ code: "LIMIT" });
  });
});
