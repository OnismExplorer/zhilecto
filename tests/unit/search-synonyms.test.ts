import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchPlan } from "@/lib/search";
import { BUILTIN_SYNONYM_GROUPS, parseSynonyms, readSynonyms, SYNONYM_LIMITS } from "@/lib/synonyms";
import { SIDEBAR_GROUPS } from "@/components/shell/sidebar-items";
import { arrange, parseSidebar } from "@/lib/sidebar";

const groups = (q: string, own: string[][] = []) => searchPlan(q, own).groups;

describe("search synonyms", () => {
  it("finds the other language for a term, typed as one word, several, or inside a sentence", () => {
    expect(groups("event loop")).toEqual([{ typed: ["event", "loop"], alts: ["事件循环"] }]);
    expect(groups("Event-Loop")).toEqual([{ typed: ["Event-Loop"], alts: ["事件循环"] }]);
    expect(groups("什么是事件循环")).toEqual([{ typed: ["事件", "循环"], alts: ["event loop"] }]);
    // The word splitter drops a lone character (二叉 | 搜索 | 树): still the same term.
    expect(groups("二叉搜索树")[0].alts).toContain("binary search tree");
  });

  it("keeps the typed words as they were, each in one group", () => {
    const plan = searchPlan("事件循环 缓存 面试");
    expect(plan.terms).toEqual(["事件循环", "缓存", "面试"]);
    expect(plan.groups.flatMap((g) => g.typed)).toEqual(plan.terms);
    expect(plan.marks).toEqual([...plan.terms, ...plan.synonyms]);
  });

  it("needs a whole word, and never searches for short or general ones", () => {
    expect(searchPlan("cached").synonyms).toEqual([]);
    expect(searchPlan("position").synonyms).toEqual([]);
    expect(searchPlan("操作系统").synonyms).toEqual(["operating system"]);
    expect(searchPlan("进程").synonyms).toEqual([]);
    expect(searchPlan("process").synonyms).toEqual(["进程"]);
    // One synonym inside another adds nothing.
    expect(searchPlan("单元测试").synonyms).toEqual(["unit test"]);
  });

  it("uses the account's own words exactly, before the built-in ones", () => {
    expect(searchPlan("k8s", [["k8s", "Kubernetes"]]).synonyms).toEqual(["Kubernetes"]);
    expect(searchPlan("Kubernetes", [["k8s", "Kubernetes"]]).synonyms).toEqual(["k8s"]);
    expect(searchPlan("缓存", [["缓存", "redis"]]).synonyms[0]).toBe("redis");
  });

  it("reads groups as typed and tolerates a damaged table", () => {
    expect(parseSynonyms(" k8s，Kubernetes、 K8S ;容器编排")).toEqual(["k8s", "Kubernetes", "容器编排"]);
    expect(readSynonyms("not json")).toEqual([]);
    expect(readSynonyms('{"a":1}')).toEqual([]);
    expect(readSynonyms(JSON.stringify([["a", 1, "b"], ["only"], "x", ["", "c", "x".repeat(SYNONYM_LIMITS.word + 1)]]))).toEqual([["a", "b"]]);
    expect(BUILTIN_SYNONYM_GROUPS).toBeGreaterThan(100);
  });
});

describe("sidebar layout", () => {
  const items = ["/a", "/b", "/c", "/d"].map((href) => ({ href }));
  const order = (o: string[]) => arrange(items, o).map((i) => i.href);

  it("orders entries, ignores unknown ones and places new ones after their usual neighbour", () => {
    expect(order([])).toEqual(["/a", "/b", "/c", "/d"]);
    expect(order(["/d", "/c", "/b", "/a"])).toEqual(["/d", "/c", "/b", "/a"]);
    expect(order(["/d", "/gone", "/b", "/a"])).toEqual(["/d", "/b", "/c", "/a"]);
    expect(order(["/c", "/b"])).toEqual(["/a", "/c", "/d", "/b"]);
  });

  it("only offers to hide pages the search palette can open", () => {
    const palette = readFileSync("src/components/shell/command-palette.tsx", "utf8");
    for (const i of SIDEBAR_GROUPS.flatMap((g) => g.items)) if (!i.fixed) expect(palette, i.label).toContain(`href: "${i.href}"`);
  });

  it("falls back to the usual sidebar on anything malformed", () => {
    for (const raw of [null, "", "{", "[]", '{"order":[1],"hidden":[],"folded":[]}']) expect(parseSidebar(raw)).toEqual({ order: [], hidden: [], folded: [] });
  });
});
