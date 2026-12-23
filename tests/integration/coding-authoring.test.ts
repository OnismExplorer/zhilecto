import { afterEach, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion, getEditableQuestion, getQuestion, listQuestions, updateQuestion } from "@/features/questions/service";
import { executeOnJudge, evaluationTask, judgeQuestionCode } from "@/features/questions/coding-judge";
import { setJudgeForTesting } from "@/lib/judge";
import { createExam, getExamView } from "@/features/exams/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { exportBackup, validateBackup } from "@/features/import-export/backup-service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));
it("persists title, samples and private tests; grades using server limits and selected mode", async () => {
  const owner = await createUser(), other = await createUser();
  const data = questionInput.parse({ type: "coding", title: "两数之和", prompt: "读取两个整数并输出和。", answerKey: { language: "java", mode: "acm", timeLimitMs: 1500, memoryLimitMb: 128, samples: [{ stdin: "1 2", expected: "3" }] }, judgeCases: [{ stdin: "private-input", expected: "private-answer" }] });
  const q = await withUser(owner, (tx) => createQuestion(tx, owner, data));
  const stored = (await withUser(owner, (tx) => getEditableQuestion(tx, q.id)))!;
  expect(await withUser(other, (tx) => getEditableQuestion(tx, q.id))).toBeNull();
  expect(stored).toMatchObject({ title: "两数之和", judgeCases: data.judgeCases });
  expect(await withUser(other, (tx) => getQuestion(tx, q.id))).toBeNull();
  expect(await withUser(other, (tx) => evaluationTask(tx, q.id))).toBeNull();
  const list = await withUser(owner, (tx) => listQuestions(tx, parseQuestionFilters({ q: "两数之和" })));
  expect(list.items[0].prompt).toBe("两数之和");
  setJudgeForTesting({ name: "test", available: true, run: async (request) => {
    expect(request).toMatchObject({ language: "java", task: { cpuSeconds: 1.5, wallSeconds: 4, memoryKb: 131072, cases: [...(data.answerKey as { samples: unknown[] }).samples, ...data.judgeCases!] } });
    return { status: "judged", passed: 1, total: 2 };
  } });
  expect(await judgeQuestionCode(owner, q.id, "source")).toMatchObject({ correct: false, score: 0 });
  await withUser(owner, (tx) => updateQuestion(tx, owner, q.id, stored.version, { ...data, answerKey: { ...data.answerKey, mode: "oi" } as typeof data.answerKey }));
  expect(await judgeQuestionCode(owner, q.id, "source")).toMatchObject({ correct: false, score: 0.5 });
  const { examId } = await withUser(owner, (tx) => createExam(tx, owner, examConfigSchema.parse({ types: ["coding"] })));
  const exam = await withUser(owner, (tx) => getExamView(tx, owner, examId));
  expect(JSON.stringify(exam)).not.toContain("private-input");
  expect(JSON.stringify(exam)).not.toContain("private-answer");
  expect(JSON.stringify(exam)).toContain("两数之和");
  const backup = validateBackup(await exportBackup(owner));
  expect(backup.errors).toEqual([]);
  expect(backup.backup?.questions[0]).toMatchObject({ title: "两数之和", judge_cases: data.judgeCases });
});

it("runs a reference solution on the judge with the question's limits and no expected answers", async () => {
  await expect(executeOnJudge("cpp", "int main(){}", ["1"], { timeLimitMs: 1000, memoryLimitMb: 64 })).rejects.toMatchObject({ code: "VALIDATION" });
  setJudgeForTesting({ name: "test", available: true, run: async () => ({ status: "unavailable" }), execute: async (request) => {
    expect(request).toMatchObject({ language: "cpp", code: "int main(){}", task: { languages: { cpp: 54 }, cpuSeconds: 1.5, memoryKb: 65536, cases: [{ stdin: "1 2\n", expected: "" }, { stdin: "x", expected: "" }] } });
    return { status: "executed", results: [{ verdict: "OK", stdout: "3\n" }, { verdict: "RE" }], source: "remote" };
  } });
  expect(await executeOnJudge("cpp", "int main(){}", ["1 2\n", "x"], { timeLimitMs: 1500, memoryLimitMb: 64 })).toEqual({ results: [{ verdict: "OK", stdout: "3\n" }, { verdict: "RE" }], source: "remote" });
  setJudgeForTesting({ name: "test", available: true, run: async () => ({ status: "unavailable" }), execute: async () => ({ status: "error", message: "判题服务返回 429", retryable: true }) });
  await expect(executeOnJudge("cpp", "int main(){}", ["1"], { timeLimitMs: 1000, memoryLimitMb: 64 })).rejects.toMatchObject({ code: "ERROR", message: "运行失败：判题服务返回 429" });
});
