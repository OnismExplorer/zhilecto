import { describe, expect, it } from "vitest";
import { checkRecall, keyPoints, terms } from "@/lib/recall";

const POINTS = `- 强缓存：不向服务器发请求，直接用本地副本
- 协商缓存：带校验信息询问服务器，未变化返回 **304**
- 先判断强缓存，失效后才协商`;

describe("默写对照", () => {
  it("reads key points from Markdown lists", () => {
    expect(keyPoints(POINTS)).toEqual(["强缓存：不向服务器发请求，直接用本地副本", "协商缓存：带校验信息询问服务器，未变化返回 304", "先判断强缓存，失效后才协商"]);
    expect(keyPoints("## 标题\n1. 第一点\n2) `code` 第二点")).toEqual(["第一点", "code 第二点"]);
  });

  it("compares Chinese as character pairs and other text as words", () => {
    expect([...terms("强缓存的本地副本")]).toEqual(expect.arrayContaining(["强缓", "缓存", "本地", "副本"]));
    expect(terms("返回 304 和 ETag")).toEqual(new Set(["返回", "304", "etag"]));
  });

  it("marks the points an answer covers and suggests a rating", () => {
    const full = checkRecall("强缓存不发请求直接用本地副本；协商缓存带上校验信息问服务器，没变就返回304；先看强缓存，失效后再协商。", POINTS)!;
    expect(full.points.map((p) => p.status)).toEqual(["covered", "covered", "covered"]);
    expect(full).toMatchObject({ covered: 3, suggested: "good" });

    const half = checkRecall("强缓存直接使用本地副本，不会请求服务器。", POINTS)!;
    expect(half.points[0].status).toBe("covered");
    expect(half.points[1].status).toBe("missed");
    expect(half.suggested).not.toBe("good");

    expect(checkRecall("完全不记得", POINTS)!.suggested).toBe("again");
    expect(checkRecall("", POINTS)).toBeNull();
    expect(checkRecall("随便写点", "")).toBeNull();
  });
});
