import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { parseMarkdownKnowledge, resolveMarkdownTaxonomy } from "@/features/import-export/markdown";
import { readBatch, unzipBatch } from "@/features/import-export/markdown-batch";

const note = "# JVM 内存\n\n认识运行时内存。\n\n## 核心概念\n堆和栈。";

describe("Markdown taxonomy metadata", () => {
  it("extracts YAML while preserving H1 title, summary and clean Markdown body", () => {
    const doc = parseMarkdownKnowledge("jvm.md", `---\ntopic: Java JVM\ntags: [Java, JVM, 内存]\n---\n\n${note}`);
    expect(doc).toMatchObject({ title: "JVM 内存", summary: "认识运行时内存。", topic: "Java JVM", tags: ["Java", "JVM", "内存"], titleFromFile: false });
    expect(doc.error).toBeUndefined();
    expect(doc.bodyMd).toBe("## 核心概念\n堆和栈。");
  });

  it("supports BOM, CRLF, block lists, quoted punctuation and case-insensitive tag deduplication", () => {
    const doc = parseMarkdownKnowledge("x.md", `\uFEFF---\r\ntopic: 'Java: 并发'\r\ntags:\r\n  - ' Java '\r\n  - java\r\n  - '线程, 锁'\r\n...\r\n${note}`);
    expect(doc).toMatchObject({ topic: "Java: 并发", tags: ["Java", "线程, 锁"] });
    expect(doc.summary).toBe("认识运行时内存。");
  });

  it("accepts a single string tag and ignores unrelated front matter properties", () => {
    const doc = parseMarkdownKnowledge("x.md", `---\ntags: Java\ntitle: ignored\ncustom: {nested: value}\n---\n${note}`);
    expect(doc).toMatchObject({ title: "JVM 内存", topic: "", tags: ["Java"] });
  });

  it("keeps old documents, code-fenced YAML and later separators compatible", () => {
    expect(parseMarkdownKnowledge("x.md", note)).toMatchObject({ topic: "", tags: [] });
    const body = "# 标题\n\n## 配置\n```yaml\n---\ntopic: 不是元数据\n---\n```\n\n---\n正文";
    expect(parseMarkdownKnowledge("x.md", body)).toMatchObject({ topic: "", tags: [], bodyMd: body.slice(6).trim() });
    expect(parseMarkdownKnowledge("x.md", "---\n普通分隔线\n\n# 标题\n正文").error).toBeUndefined();
  });

  it.each([
    "topic: [不是字符串]", "tags: {name: Java}", "tags: [Java, null]", "topic: null",
    "tags: [未闭合", "topic: A\ntopic: B", "- not-a-map", "tags: !!js/function 'function(){}'",
    `topic: ${"长".repeat(51)}`, `tags: [${"长".repeat(31)}]`,
    `tags: [${Array.from({ length: 11 }, (_, i) => `tag${i}`).join(",")}]`,
  ])("reports invalid metadata without importing it: %s", (yaml) => {
    expect(parseMarkdownKnowledge("x.md", `---\n${yaml}\n---\n${note}`).error).toBeTruthy();
  });

  it("reports missing closing marker and limits metadata size", () => {
    expect(parseMarkdownKnowledge("x.md", `---\ntopic: Java\n${note}`).error).toMatch(/结束分隔符/);
    expect(parseMarkdownKnowledge("x.md", `---\ncustom: ${"a".repeat(16_384)}\n---\n${note}`).error).toMatch(/16,384/);
  });

  it("preserves file topics unless overridden and merges public tags without silent overflow", () => {
    const file = { topic: "Java JVM", tags: ["Java", "JVM"] };
    expect(resolveMarkdownTaxonomy(file, { topic: "", tags: ["java", "学习"] }))
      .toEqual({ topic: "Java JVM", tags: ["Java", "JVM", "学习"] });
    expect(resolveMarkdownTaxonomy(file, { topic: "统一分类", tags: [] }).topic).toBe("统一分类");
    expect(resolveMarkdownTaxonomy(file, { topic: "", tags: Array.from({ length: 9 }, (_, i) => `extra${i}`) }).error).toMatch(/最多/);
  });

  it("keeps per-file taxonomy and metadata errors through actual ZIP batch parsing", () => {
    const archive = zipSync({
      "notes/a.md": strToU8(`---\ntopic: Java JVM\ntags: [Java, JVM]\n---\n${note}`),
      "notes/b.md": strToU8(`---\ntags: [bad\n---\n${note}`),
    });
    const batch = readBatch(unzipBatch(archive).files);
    expect(batch.docs[0]).toMatchObject({ topic: "Java JVM", tags: ["Java", "JVM"] });
    expect(batch.docs[0].error).toBeUndefined();
    expect(batch.docs[1].error).toMatch(/YAML/);
  });
});
