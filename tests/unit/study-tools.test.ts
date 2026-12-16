import { describe, expect, it } from "vitest";
import { nestedTopics, topicSubtreeIds, topicTree } from "@/lib/taxonomy";
import { checkerStdin, checkerVerdict, CHECKER_TEMPLATES } from "@/lib/coding-task";
import { validateTypeData } from "@/lib/question-types";
import { storedPresets } from "@/features/practice/practice-config";
import { createLayout, type LayoutUpdate } from "@/features/graph/layout";

describe("topic tree", () => {
  const list = [
    { id: "r", parentId: "f", name: "React" },
    { id: "f", parentId: null, name: "前端" },
    { id: "h", parentId: "r", name: "Hooks" },
    { id: "b", parentId: null, name: "后端" },
    { id: "o", parentId: "missing", name: "孤儿" },
    { id: "x", parentId: "y", name: "环 X" },
    { id: "y", parentId: "x", name: "环 Y" },
  ];
  it("orders parents before children with depth and path; orphans and cycles become roots", () => {
    const tree = topicTree(list);
    expect(tree.map((t) => [t.id, t.depth])).toEqual([["f", 0], ["r", 1], ["h", 2], ["b", 0], ["o", 0], ["x", 0], ["y", 1]]);
    expect(tree.find((t) => t.id === "h")!.path).toEqual(["前端", "React", "Hooks"]);
    expect(nestedTopics(list).find((t) => t.id === "h")!.label).toBe("前端 › React › Hooks");
    expect(new Set(tree.map((t) => t.id)).size).toBe(list.length);
  });
  it("collects a subtree", () => {
    expect(topicSubtreeIds(list, "f").sort()).toEqual(["f", "h", "r"]);
    expect(topicSubtreeIds(list, "x").sort()).toEqual(["x", "y"]);
  });
});

describe("custom checker protocol", () => {
  it("passes input, output and expected as one JSON line; AC (and friends) on the first line accepts", () => {
    expect(JSON.parse(checkerStdin({ stdin: "1 2\n", expected: "3\n" }, "3\n"))).toEqual({ input: "1 2\n", output: "3\n", expected: "3\n" });
    expect(checkerVerdict("AC\n")).toEqual({ accepted: true });
    expect(checkerVerdict(" ok \r\n很好")).toEqual({ accepted: true, message: "很好" });
    expect(checkerVerdict("WA\n期望 3")).toEqual({ accepted: false, message: "期望 3" });
    expect(checkerVerdict("")).toEqual({ accepted: false });
    expect(checkerVerdict("差一点")).toEqual({ accepted: false, message: "差一点" });
  });
  it("keeps the checker only while it is used, and requires code when it is", () => {
    expect(validateTypeData("coding", null, { language: "python", comparison: "checker", checker: { language: "python", code: " " } })).toMatchObject({ ok: false });
    const kept = validateTypeData("coding", null, { language: "python", comparison: "checker", checker: { language: "javascript", code: CHECKER_TEMPLATES.javascript } });
    expect(kept).toMatchObject({ ok: true, answerKey: { checker: { language: "javascript" } } });
    const dropped = validateTypeData("coding", null, { language: "python", comparison: "tokens", checker: { language: "python", code: "print('AC')" } });
    expect(dropped.ok && (dropped.answerKey as { checker?: unknown }).checker).toBeUndefined();
  });
});

describe("practice presets", () => {
  it("reads stored presets leniently", () => {
    const good = { id: "6f9b3f7e-8d43-4b5c-9a3c-1f2e3d4c5b6a", name: "睡前", config: { count: 10, order: "random" } };
    expect(storedPresets.parse([good, { id: "x" }, null])).toEqual([{ ...good, config: { count: 10, order: "random" } }]);
    expect(storedPresets.parse("not a list")).toEqual([]);
  });
});

describe("graph layout", () => {
  it("settles off the caller's thread in slices and reports positions in node order", async () => {
    const updates: LayoutUpdate[] = [];
    const done = new Promise<void>((resolve) => {
      const layout = createLayout((u) => {
        updates.push(u);
        if (u.done) resolve();
      }, 4);
      const nodes = Array.from({ length: 300 }, (_, i) => ({ kind: (i % 10 ? "question" : "topic") as "question" | "topic", r: 4, x: (i % 17) * 3, y: Math.floor(i / 17) * 3 }));
      const links = nodes.map((_, i) => ({ s: i - (i % 10), t: i, kind: "contains" as const })).filter((l) => l.s !== l.t);
      layout.run({ type: "init", gen: 7, nodes, links, anchor: 0, alpha: 1, reduced: true });
    });
    await done;
    expect(updates.length).toBeGreaterThan(1);
    const last = updates.at(-1)!;
    expect(last.gen).toBe(7);
    expect(last.positions).toHaveLength(600);
    // The anchor stays where it was.
    expect([last.positions[0], last.positions[1]]).toEqual([0, 0]);
    expect([...last.positions].every(Number.isFinite)).toBe(true);
  });
});
