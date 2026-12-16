import { describe, expect, it } from "vitest";
import { matchSnippet } from "@/lib/search";

describe("matchSnippet", () => {
  const long = "前言".repeat(40) + "这里讲 Redis 的 AOF 重写过程" + "后记".repeat(40);

  it("is empty when every term is already shown or found nowhere", () => {
    expect(matchSnippet("Redis 持久化", [{ label: "答案", text: "AOF 与 RDB" }], ["redis"])).toBeNull();
    expect(matchSnippet("Redis 持久化", [{ label: "答案", text: "AOF 与 RDB" }], ["集群"])).toBeNull();
  });

  it("cuts a window around the first hidden term, case-insensitively, in field order", () => {
    const hit = matchSnippet("Redis 持久化", [{ label: "要点", text: "无关" }, { label: "答案", text: long }], ["redis", "aof"], 30)!;
    expect(hit.label).toBe("答案");
    expect(hit.text.startsWith("…") && hit.text.endsWith("…")).toBe(true);
    expect(hit.text).toContain("AOF");
    expect(hit.text.replace(/…/g, "").length).toBeLessThanOrEqual(30);
  });

  it("starts at a clause before the hit instead of mid-word", () => {
    const text = "前文".repeat(30) + "使用白名单过滤，限制链接协议为 http(s)；设置 CSP" + "后文".repeat(30);
    expect(matchSnippet("XSS", [{ label: "答案", text }], ["协议"], 40)!.text).toMatch(/^…限制链接协议/);
  });

  it("keeps short fields whole and collapses whitespace", () => {
    expect(matchSnippet("标题", [{ label: "正文", text: "第一行\n\n  第二行 ETag" }], ["etag"])).toEqual({ label: "正文", text: "第一行 第二行 ETag" });
  });
});
