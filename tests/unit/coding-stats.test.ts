import { describe, expect, it } from "vitest";
import { aboutDuration } from "@/lib/duration";
import { codingStats, median, type CodingQuestionInfo, type JudgedSubmission } from "@/features/insights/coding-stats";

const question = (id: string, extra: Partial<CodingQuestionInfo> = {}): [string, CodingQuestionInfo] => [id, { id, title: `题 ${id}`, topicId: "t1", topicName: "数组", difficulty: "easy", tags: [], ...extra }];
const questions = new Map([question("a", { tags: ["双指针", "数学"] }), question("b", { topicId: "t2", topicName: "图论", difficulty: "hard" }), question("c", { topicId: null, topicName: null, difficulty: "medium" })]);
let clock = 0;
const sub = (questionId: string, taskId: string, attempt: number, verdict: JudgedSubmission["verdict"], extra: Partial<JudgedSubmission> = {}): JudgedSubmission => ({
  id: `${taskId}-${attempt}`, questionId, taskId, attempt, verdict, language: "python", passed: verdict === "AC" ? 3 : 1, total: 3, spentMs: null, at: new Date(1_700_000_000_000 + ++clock * 1000), examId: null, ...extra,
});
const stats = (rows: JudgedSubmission[]) => codingStats(rows, questions, (l) => l.toUpperCase());

describe("coding statistics", () => {
  it("names a typical time without needless seconds", () => {
    expect([45_000, 125_000, 908_000, 4_530_000].map(aboutDuration)).toEqual(["45 秒", "2 分 5 秒", "15 分钟", "1 小时 16 分"]);
  });

  it("counts questions once, and first attempts, attempts and time until the first pass per practice item", () => {
    const s = stats([
      sub("a", "p1", 1, "WA", { spentMs: 60_000 }), sub("a", "p1", 2, "AC", { spentMs: 120_000 }), sub("a", "p1", 3, "AC", { spentMs: 500_000 }),
      sub("a", "p2", 1, "AC", { spentMs: 40_000 }),
      sub("b", "p3", 1, "TLE"), sub("b", "p3", 2, "WA"),
    ]);
    // p1 passed on its second attempt after 120 s, p2 on the first after 40 s.
    expect(s.totals).toEqual({ tried: 2, solved: 1, submissions: 6, accepted: 3, firstTry: 1 / 3, attemptsToPass: 1.5, medianMs: 80_000 });
    expect(s.errors).toEqual([{ verdict: "WA", count: 2 }, { verdict: "TLE", count: 1 }]);
  });

  it("groups by language, topic, difficulty and tag, the weakest topics first", () => {
    const s = stats([sub("a", "p1", 1, "AC"), sub("a", "p2", 1, "WA", { language: "go" }), sub("b", "p3", 1, "WA"), sub("c", "p4", 1, "AC")]);
    expect(s.languages.map((g) => [g.name, g.solved, g.tried])).toEqual([["PYTHON", 2, 3], ["GO", 0, 1]]);
    expect(s.topics.map((g) => [g.key, g.name, g.solved, g.tried])).toEqual([["t2", "图论", 0, 1], ["none", "未分类", 1, 1], ["t1", "数组", 1, 1]].sort((x, y) => Number(x[2]) - Number(y[2]) || String(x[1]).localeCompare(String(y[1]), "zh")));
    expect(s.difficulties.map((g) => g.name)).toEqual(["简单", "中等", "困难"]);
    expect(s.tags.map((g) => g.name).sort()).toEqual(["双指针", "数学"].sort());
  });

  it("lists questions failed at least twice, unsolved ones first, with the latest verdict", () => {
    const s = stats([
      sub("a", "p1", 1, "WA"), sub("a", "p1", 2, "WA"), sub("a", "p1", 3, "RE"), sub("a", "p1", 4, "AC"),
      sub("b", "p2", 1, "WA"), sub("b", "p2", 2, "TLE"),
      sub("c", "p3", 1, "WA"),
    ]);
    expect(s.stuck).toEqual([{ id: "b", title: "题 b", failed: 2, solved: false, verdict: "TLE" }, { id: "a", title: "题 a", failed: 3, solved: true, verdict: "RE" }]);
  });

  it("leaves out questions that are gone, and has nothing to say without submissions", () => {
    expect(stats([sub("gone", "p1", 1, "AC")]).totals).toEqual({ tried: 0, solved: 0, submissions: 0, accepted: 0, firstTry: null, attemptsToPass: null, medianMs: null });
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
  });
});
