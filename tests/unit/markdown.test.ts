import { describe, expect, it } from "vitest";
import { parseMarkdownKnowledge, safeFileName } from "@/features/import-export/markdown";
import { extractHeadings, safeUrl } from "@/components/markdown";

describe("Markdown knowledge import", () => {
  it("uses the first H1 as title and the rest as body", () => {
    const md = "# 浏览器缓存\n\n浏览器缓存通过复用资源或验证资源是否变化，减少重复传输。\n\n## 核心概念\n\n总结。\n";
    const res = parseMarkdownKnowledge("cache.md", md);
    expect(res.title).toBe("浏览器缓存");
    expect(res.titleFromFile).toBe(false);
    expect(res.bodyMd.startsWith("## 核心概念")).toBe(true);
    expect(res.bodyMd).not.toContain("# 浏览器缓存");
    expect(res.summary).toBe("浏览器缓存通过复用资源或验证资源是否变化，减少重复传输。");
  });

  it("falls back to the file name and ignores # inside code fences", () => {
    const md = "```bash\n# not a title\n```\n\n## 小节\n内容";
    const res = parseMarkdownKnowledge("TCP 三次握手.md", md);
    expect(res.title).toBe("TCP 三次握手");
    expect(res.titleFromFile).toBe(true);
    expect(res.summary).toBe("");
  });

  it("normalizes CRLF and BOM", () => {
    const res = parseMarkdownKnowledge("a.md", "﻿# 标题\r\n\r\n正文\r\n");
    expect(res.title).toBe("标题");
    expect(res.bodyMd).toBe("正文");
  });

  it("produces safe export file names", () => {
    expect(safeFileName('a/b\\c:d*?"<>|')).toBe("a-b-c-d------");
    expect(safeFileName("..")).toBe("untitled");
  });
});

describe("Markdown rendering safety", () => {
  it("allows only http(s)/mailto links and https images", () => {
    expect(safeUrl("javascript:alert(1)", "href")).toBe("");
    expect(safeUrl("https://example.com", "href")).toBe("https://example.com");
    expect(safeUrl("mailto:a@b.c", "href")).toBe("mailto:a@b.c");
    expect(safeUrl("http://example.com/a.png", "src")).toBe("");
    expect(safeUrl("https://example.com/a.png", "src")).toBe("https://example.com/a.png");
    expect(safeUrl("data:image/png;base64,xx", "src")).toBe("");
    expect(safeUrl("#h-section", "href")).toBe("#h-section");
  });

  it("extracts h2/h3 headings outside code fences", () => {
    expect(extractHeadings("## 一\n```\n## 不是\n```\n### 二")).toEqual([
      { level: 2, text: "一", id: "h-一" },
      { level: 3, text: "二", id: "h-二" },
    ]);
  });
});
