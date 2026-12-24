import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runInBrowser } from "@/components/code/browser-runner";
import { runtimeFor, stressTest } from "@/features/questions/run-programs";
import { casesThatFit, CODING_LIMITS, type CodingCase, type Verdict } from "@/lib/coding-task";
import { calledFunction, freshInputs, GENERATOR_LANGUAGES, generatorTemplate, seedsFrom } from "@/lib/random-tests";

vi.mock("@/features/questions/actions", () => ({ executeCasesAction: vi.fn() }));
vi.mock("@/components/code/browser-runner", () => ({
  prepareRuntime: vi.fn(async () => {}),
  runInBrowser: vi.fn(),
  prepareChecker: vi.fn(async () => ({ check: async (c: CodingCase, output: string) => ({ accepted: Math.abs(Number(output) - Number(c.expected)) < 2, message: "差得太多" }) })),
}));

/** Programs of the tests: what each does with an input. */
const PROGRAMS: Record<string, (stdin: string) => string | { verdict: Verdict; message: string }> = {
  numbers: (seed) => `${Number(seed) * 3}\n`,
  constant: () => "7\n",
  silent: () => "",
  double: (s) => `${Number(s) * 2}\n`,
  doubleLoose: (s) => `${Number(s) * 2}  \n\n`,
  wrongAbove30: (s) => `${Number(s) > 30 ? 0 : Number(s) * 2}\n`,
  crashesAbove30: (s) => (Number(s) > 30 ? { verdict: "RE", message: "boom" } : `${Number(s) * 2}\n`),
  offByOne: (s) => `${Number(s) * 2 + 1}\n`,
};
const calls: string[] = [];
vi.mocked(runInBrowser).mockImplementation(async (_l, code, cases) => {
  calls.push(`${code}:${cases.length}`);
  return cases.map((c) => {
    const r = PROGRAMS[code](c.stdin);
    return typeof r === "string" ? { verdict: "AC" as const, stdout: r, stderr: "", timeMs: 1 } : { verdict: r.verdict, stdout: "", stderr: "", message: r.message, timeMs: 1 };
  });
});
afterEach(() => void calls.splice(0));

const program = (code: string) => ({ language: "javascript" as const, code });
const stress = (generator: string, reference: string, subject: string, extra: Partial<Parameters<typeof stressTest>[0]> = {}) =>
  stressTest({ generator: program(generator), reference: program(reference), subject: program(subject), judgeLanguages: [], rules: { comparison: "tokens" }, timeLimitMs: 1000, memoryLimitMb: 128, from: 1, rounds: 100, signal: new AbortController().signal, ...extra });

describe("comparing two solutions on random inputs", () => {
  it("reports the shortest input of the first batch the two answer differently", async () => {
    // 3 × seed: 33 (seed 11) is the first above 30, and no shorter than the others of its batch.
    expect(await stress("numbers", "double", "wrongAbove30")).toMatchObject({ kind: "found", seed: 11, input: "33\n", expected: "66\n", actual: "0\n", label: "答案错误" });
    // Nothing is run after the batch that decided it.
    expect(calls).toEqual(["numbers:5", "double:5", "wrongAbove30:5", "numbers:20", "double:20", "wrongAbove30:20"]);
  });

  it("counts a crash of the program under test as a difference, with its message", async () => {
    expect(await stress("numbers", "double", "crashesAbove30")).toMatchObject({ kind: "found", seed: 11, label: "运行错误", message: "boom", expected: "66\n" });
  });

  it("blames the generator or the reference when it is them that fail", async () => {
    expect(await stress("numbers", "crashesAbove30", "double")).toMatchObject({ kind: "broken", who: "reference", seed: 11, input: "33\n", message: "boom" });
    expect(await stress("silent", "double", "double")).toMatchObject({ kind: "broken", who: "generator", seed: 1, label: "没有输出" });
    expect(await stress("numbers", "silent", "double")).toMatchObject({ kind: "broken", who: "reference", label: "没有输出" });
  });

  it("compares as the question does, and does not run an input twice", async () => {
    expect(await stress("numbers", "double", "doubleLoose")).toEqual({ kind: "same", compared: 100, repeated: 0 });
    expect(await stress("numbers", "double", "doubleLoose", { rules: { comparison: "exact" } })).toMatchObject({ kind: "found", seed: 1 });
    expect(await stress("constant", "double", "double")).toEqual({ kind: "same", compared: 1, repeated: 99 });
  });

  it("lets the question's checker decide when several outputs are right", async () => {
    const rules = { comparison: "checker" as const, checker: { language: "javascript" as const, code: "x" } };
    expect(await stress("numbers", "double", "offByOne", { rules })).toMatchObject({ kind: "same" });
    expect(await stress("numbers", "double", "wrongAbove30", { rules })).toMatchObject({ kind: "found", message: "差得太多" });
  });

  it("goes on from a later seed", async () => {
    expect(await stress("numbers", "double", "wrongAbove30", { from: 200, rounds: 5 })).toMatchObject({ kind: "found", seed: 200 });
  });
});

describe("generator programs", () => {
  it("start with a template for every language and style, calling the question's function", () => {
    for (const language of GENERATOR_LANGUAGES) {
      expect(generatorTemplate(language, "function", "maxSubArray([1, 2])")).toContain("maxSubArray(");
      expect(generatorTemplate(language, "sql")).toContain("CREATE TABLE");
    }
    expect(calledFunction("  _.chunk([1], 2)")).toBe("_.chunk");
    expect(calledFunction("(async () => 1)()")).toBe("solve");
  });

  it.each([["javascript", "node", "-e"], ["python", "python3", "-c"]] as const)("the %s template prints the same input for the same seed, others for others", (language, bin, flag) => {
    const run = (style: "stdio" | "function" | "sql", seed: number) => execFileSync(bin, [flag, generatorTemplate(language, style, "f(1)")], { input: `${seed}\n`, encoding: "utf8" });
    const outputs = seedsFrom(1, 6).map((s) => run("stdio", s));
    expect(run("stdio", 3)).toBe(outputs[2]);
    expect(new Set(outputs).size).toBe(6);
    for (const [i, out] of outputs.entries()) {
      const [n, numbers] = out.trimEnd().split("\n");
      expect(numbers.split(" ")).toHaveLength(Number(n));
      expect(Number(n)).toBeLessThanOrEqual(i + 2);
    }
    expect(run("function", 2)).toMatch(/^f\(\[-?\d+(, ?-?\d+|,-?\d+)*\]\)\n$/);
    expect(run("sql", 2)).toMatch(/^CREATE TABLE t .*;\n(INSERT INTO t VALUES \(\d+, -?\d+\);\n)+$/);
  });

  it("keeps only new inputs that are neither empty nor too long", () => {
    const made = ["a", "b", "a", " \n", "xxxx", "old"].map((input, seed) => ({ seed, input }));
    expect(freshInputs(made, ["old"], 3)).toEqual({ fresh: [{ seed: 0, input: "a" }, { seed: 1, input: "b" }], repeated: 2, tooLong: 1, empty: 1 });
  });

  it("run where answers in their language are judged", () => {
    expect(runtimeFor("python", ["python", "cpp"])).toBe("server");
    expect(runtimeFor("python", [])).toBe("browser");
    expect(runtimeFor("cpp", [])).toBeNull();
    expect(runtimeFor("sql", ["sql"])).toBe("browser");
  });
});

describe("room for more cases", () => {
  const c = (n: number): CodingCase => ({ stdin: "x".repeat(n), expected: "" });
  it("counts how many fit by number and by size", () => {
    expect(casesThatFit(Array(CODING_LIMITS.cases - 2).fill(c(1)), Array(5).fill(c(1)))).toBe(2);
    expect(casesThatFit([], Array(5).fill(c(10)))).toBe(5);
    const big = Array(100).fill(c(60_000));
    const n = casesThatFit([], big);
    expect(n).toBeGreaterThan(60);
    expect(n).toBeLessThan(67);
  });
});
