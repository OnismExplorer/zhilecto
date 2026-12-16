import { describe, expect, it } from "vitest";
import { contrast, hexToHsv, hexToRgb, hsvToHex, rgbToHex, rgbToHsv } from "@/lib/color";
import { isLabelColor, labelAttrs, labelColorSchema } from "@/lib/taxonomy";
import { masteryGroups, masteryTone } from "@/lib/mastery";
import { feedbackHint, feedbackLine, feedbackTone, streakLine } from "@/lib/feedback";
import { resultMessage } from "@/lib/metrics";

describe("colour conversions", () => {
  it("round-trips hex, RGB and HSV", () => {
    expect(hexToRgb("#6C5CE7")).toEqual({ r: 108, g: 92, b: 231 });
    expect(hexToRgb("abc")).toEqual({ r: 170, g: 187, b: 204 });
    expect(hexToRgb("#12345")).toBeNull();
    for (const hex of ["#6c5ce7", "#ff0000", "#00ff7f", "#0a4d3a", "#ffffff", "#000000", "#808080"]) {
      expect(hsvToHex(hexToHsv(hex)!)).toBe(hex);
    }
    expect(rgbToHsv({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHex({ r: 300, g: -4, b: 15.6 })).toBe("#ff0010");
    expect(contrast({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 0);
  });
  it("accepts palette names and lower-cased custom colours", () => {
    expect(labelColorSchema.parse("#6C5CE7")).toBe("#6c5ce7");
    expect(labelColorSchema.parse("teal")).toBe("teal");
    expect(labelColorSchema.safeParse("#zzzzzz").success).toBe(false);
    expect(isLabelColor("#6c5ce7") && isLabelColor("blue") && !isLabelColor("navy")).toBe(true);
    expect(labelAttrs("#6c5ce7")).toEqual({ "data-label": "custom", style: { "--label-base": "#6c5ce7" } });
    expect(labelAttrs("blue")).toEqual({ "data-label": "blue" });
    expect(labelAttrs(null)).toEqual({});
  });
});

describe("mastery by topic and tag", () => {
  const base = { prompt: "p", topicColor: null, knowledge: [] as { id: string; title: string }[] };
  it("averages scores per group, weakest first, with the knowledge behind the wrong answers", () => {
    const { topics, tags } = masteryGroups([
      { ...base, questionId: "1", topicId: "net", topicName: "网络", tags: [{ id: "http", name: "HTTP", color: "blue" }], knowledge: [{ id: "k1", title: "缓存" }], score: 1, wrong: false },
      { ...base, questionId: "2", topicId: "net", topicName: "网络", tags: [{ id: "http", name: "HTTP", color: "blue" }], knowledge: [{ id: "k1", title: "缓存" }, { id: "k2", title: "状态码" }], score: 0, wrong: true },
      { ...base, questionId: "3", topicId: null, topicName: null, tags: [], score: 0.5, wrong: true },
      { ...base, questionId: "4", topicId: "js", topicName: "JS", tags: [], score: null, wrong: false },
    ]);
    // Weakest first; ties by size; groups without a score last.
    expect(topics.map((t) => [t.name, t.accuracy])).toEqual([["网络", 0.5], ["未分类", 0.5], ["JS", null]]);
    const net = topics.find((t) => t.id === "net")!;
    expect(net).toMatchObject({ total: 2, scored: 2, correct: 1, wrong: 1, wrongQuestions: [{ questionId: "2" }] });
    expect(net.knowledge).toEqual([
      { id: "k1", title: "缓存", questions: 2, wrong: 1 },
      { id: "k2", title: "状态码", questions: 1, wrong: 1 },
    ]);
    expect(tags).toEqual([expect.objectContaining({ name: "HTTP", color: "blue", accuracy: 0.5 })]);
    expect([masteryTone(0.9), masteryTone(0.6), masteryTone(0.1), masteryTone(null)]).toEqual(["good", "hard", "again", "none"]);
  });
});

describe("feedback words", () => {
  it("never end with a full stop and stay stable for a seed", () => {
    for (const tone of ["right", "partial", "wrong"] as const) {
      for (const seed of ["a", "b", "c", "d", "e", "f", "g"]) expect(feedbackLine(tone, seed)).not.toMatch(/[。.]$/);
      expect(feedbackHint(tone, 0.5)).not.toMatch(/[。.]$/);
    }
    expect(feedbackLine("right", "x")).toBe(feedbackLine("right", "x"));
    expect(feedbackTone(false, 0.5)).toBe("partial");
    expect(streakLine(6)).toBe("连对 6 题，手感火热");
    for (const a of [0.99, 0.9, 0.75, 0.55, 0.1, null]) for (const seed of ["1", "2"]) expect(resultMessage(a, seed).text).not.toMatch(/。$/);
  });
});
