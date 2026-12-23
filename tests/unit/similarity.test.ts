import { describe, expect, it } from "vitest";
import { pairKey, similarGroups, similarity, tokenize } from "@/features/duplicates/similarity";

const score = (a: string, b: string) => similarity(tokenize(a), tokenize(b));

describe("question similarity", () => {
  it("sees through wording that only introduces the question", () => {
    expect(score("什么是死锁？", "死锁是什么")).toBe(1);
    expect(score("HashMap 的原理", "简述 HashMap 原理。")).toBe(1);
    expect(score("讲讲你对 synchronized 的理解", "谈谈 synchronized")).toBeGreaterThan(0.75);
    expect(score("Redis 的持久化机制有哪些？", "Redis 有哪些持久化方式？")).toBeGreaterThan(0.55);
  });

  it("keeps apart questions that differ in what they ask about", () => {
    expect(score("什么是线程？", "什么是进程？")).toBeLessThan(0.3);
    expect(score("ConcurrentHashMap 的原理", "HashMap 的原理")).toBeLessThan(0.75);
    expect(score("HTTP/1.1 与 HTTP/2 的区别", "HTTP/2 与 HTTP/3 的区别")).toBeLessThan(0.75);
    expect(score("为什么用索引", "如何用索引")).toBeLessThan(0.75);
    expect(score("== 和 === 的区别", "& 和 && 的区别")).toBeLessThan(0.75);
    expect(score("", "什么是死锁")).toBe(0);
    expect(score("什么是", "有哪些")).toBe(0);
  });

  it("groups similar items, the closest first, without the pairs marked as different", () => {
    const items = [
      { id: "a", text: "TCP 三次握手的过程" },
      { id: "b", text: "简述 TCP 三次握手过程" },
      { id: "c", text: "索引失效的场景有哪些" },
      { id: "d", text: "什么是索引失效的场景" },
      { id: "e", text: "TCP 四次挥手的过程" },
      { id: "f", text: "TCP 三次握手的过程？" },
    ];
    const groups = similarGroups(items, 0.75);
    expect(groups.map((g) => [...g.ids].sort())).toEqual(expect.arrayContaining([["a", "b", "f"], ["c", "d"]]));
    expect(groups).toHaveLength(2);
    const rest = similarGroups(items, 0.75, new Set([pairKey("d", "c"), pairKey("a", "f"), pairKey("f", "b")]));
    expect(rest.map((g) => [...g.ids].sort())).toEqual([["a", "b"]]);
  });

  it("finds every pair a full comparison finds, and stays fast on a large library", () => {
    const words = ["索引", "事务", "缓存", "线程", "锁", "队列", "Redis", "MySQL", "Kafka", "一致性", "隔离级别", "持久化", "分布式", "调度", "网络", "协议", "GC", "内存", "模型", "回收"];
    let seed = 11;
    const next = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const texts = Array.from({ length: 300 }, () => Array.from({ length: 3 + next(4) }, () => words[next(words.length)]).join(next(2) ? "的" : " 与 "));
    const items = texts.map((text, i) => ({ id: String(i).padStart(4, "0"), text }));
    const tokens = texts.map(tokenize);
    const paired = new Set<string>();
    for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) if (similarity(tokens[i], tokens[j]) >= 0.75) paired.add(items[i].id).add(items[j].id);
    // Everyone in a group has a partner; whoever is left over has none that is free too.
    const grouped = new Set(similarGroups(items, 0.75).flatMap((g) => g.ids));
    expect([...grouped].every((id) => paired.has(id))).toBe(true);
    const free = [...paired].filter((id) => !grouped.has(id)).map(Number);
    for (const i of free) for (const j of free) if (i !== j) expect(similarity(tokens[i], tokens[j])).toBeLessThan(0.75);

    // Every question two parts of a few hundred terms: far more alike than a real library.
    const term = () => words[next(words.length)] + words[next(words.length)];
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), text: `${term()}为什么比${term()}更适合${term()}场景` }));
    const start = performance.now();
    similarGroups(many, 0.55);
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
