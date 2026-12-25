import { spawnSync } from "node:child_process";
import { strToU8, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";
import { CODING_LIMITS } from "@/lib/coding-task";
import { parseMemory, parseTime, readProblemFiles, readProblemPackages, takeSamples, unzipPackage, type PackageProblem } from "@/lib/problem-package";
import { mathToText } from "@/lib/math-text";
import { parseXml } from "@/lib/xml";
import { plainMath, texToMarkdown } from "@/lib/tex-markdown";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])) as Zippable);
const read = (files: Record<string, string | Uint8Array>) => {
  const { files: unpacked, fatal } = unzipPackage(zip(files));
  return fatal ? { problems: [] as PackageProblem[], fatal } : readProblemPackages(unpacked);
};

/** A Polygon package as its "Full" download lays it out. */
const problemXml = (extra = { checker: "std::ncmp.cpp", assets: "", tests: "", judging: "" }) => `<?xml version="1.0" encoding="utf-8" standalone="no"?>
<problem revision="7" short-name="max-sum" url="https://polygon.codeforces.com/p1/author/max-sum">
    <names><name language="russian" value="Сумма"/><name language="english" value="Max &amp; Sum"/></names>
    <statements>
        <statement charset="UTF-8" language="english" mathjax="true" path="statements/english/problem.tex" type="application/x-tex"/>
        <statement language="english" path="statements/.pdf/english/problem.pdf" type="application/pdf"/>
    </statements>
    <judging cpu-name="Intel" cpu-speed="3600" input-file="" output-file="" ${extra.judging}>
        <testset name="pretests"><time-limit>1</time-limit><tests/></testset>
        <testset name="tests">
            <time-limit>1500</time-limit><memory-limit>268435456</memory-limit><test-count>4</test-count>
            <input-path-pattern>tests/%02d</input-path-pattern><answer-path-pattern>tests/%02d.a</answer-path-pattern>
            <tests>
                <test method="manual" sample="true"/>
                <test method="manual"/>
                <test cmd="gen 10 1" method="generated"/>
                <test cmd="gen 100000 2" method="generated"/>${extra.tests}
            </tests>
        </testset>
    </judging>
    <files><resources><file path="files/olymp.sty"/></resources></files>
    <assets>
        <checker name="${extra.checker}" type="testlib"><source path="files/check.cpp" type="cpp.g++17"/></checker>${extra.assets}
        <solutions>
            <solution tag="wrong-answer"><source path="solutions/wa.py" type="python.3"/></solution>
            <solution tag="main"><source path="solutions/main.cpp" type="cpp.g++17"/></solution>
        </solutions>
    </assets>
    <tags><tag value="dp"/><tag value="*1300"/></tags>
</problem>`;
const properties = {
  name: "Max & Sum", timeLimit: 1500, memoryLimit: 268435456, legend: "You are given $n$ integers $a_1, a_2, \\ldots, a_n$ ($1 \\le n \\le 10^5$).\n\nFind the \\textbf{largest} sum of a segment.\n\n\\includegraphics{pic.png}",
  input: "The first line contains $n$.", output: "Print one integer.", notes: "In the first example, take \\t{2 3}.", tutorial: "Kadane, $O(n)$.", sampleTests: [],
};
const polygon = {
  "problem.xml": problemXml(), "statements/english/problem-properties.json": JSON.stringify(properties), "statements/english/pic.png": PNG, "statements/english/problem.tex": "unused",
  "tests/01": "2\r\n2 3\r\n", "tests/01.a": "5\r\n", "tests/02": "1\n-4\n", "tests/02.a": "-4\n", "tests/03": "3\n1 -2 3\n",
  "solutions/main.cpp": "#include <iostream>\nint main() {}\n", "solutions/wa.py": "print(0)\n", "files/check.cpp": "int main() {}", "check.exe": "x",
};

describe("Polygon packages", () => {
  it("become a question with statement, limits, examples, tests and the main solution", () => {
    const { problems: [p], fatal } = read(polygon);
    expect(fatal).toBeUndefined();
    expect(p).toMatchObject({ source: "polygon", externalId: "polygon:max-sum", title: "Max & Sum", sourceUrl: "https://polygon.codeforces.com/p1/author/max-sum", timeLimitMs: 1500, memoryLimitMb: 256, comparison: "tokens", language: "cpp", difficulty: "easy", tags: ["dp"] });
    expect(p.prompt).toBe("You are given $n$ integers $a_1, a_2, \\ldots, a_n$ ($1 \\le n \\le 10^5$).\n\nFind the **largest** sum of a segment.\n\n![](pic.png)\n\n## 输入\n\nThe first line contains $n$.\n\n## 输出\n\nPrint one integer.\n\n## 提示\n\nIn the first example, take `2 3`.");
    expect(p.samples).toEqual([{ stdin: "2\n2 3\n", expected: "5\n" }]);
    expect(p.hidden).toEqual([{ stdin: "1\n-4\n", expected: "-4\n" }, { stdin: "3\n1 -2 3\n", expected: "" }]);
    expect(p.answerMd).toBe("```cpp\n#include <iostream>\nint main() {}\n```\n\nKadane, $O(n)$.");
    expect(p.images).toEqual([{ target: "pic.png", name: "pic.png", bytes: PNG }]);
    // Test 3 has no answer file, test 4 is generated and not in the package.
    expect(p.notes).toEqual([expect.stringContaining("1 个用例没有期望输出"), expect.stringContaining("1 个测试点要运行生成器才有")]);
  });

  it("reads the statement from its sections or the whole TeX file when there is no JSON", () => {
    const { "statements/english/problem-properties.json": _, ...rest } = polygon;
    const sections = read({ ...rest, "statement-sections/english/name.tex": "Named", "statement-sections/english/legend.tex": "Legend $x_1$.", "statement-sections/english/input.tex": "In.", "statement-sections/english/output.tex": "Out." }).problems[0];
    expect(sections).toMatchObject({ title: "Named", prompt: "Legend $x_1$.\n\n## 输入\n\nIn.\n\n## 输出\n\nOut." });
    const tex = read({ ...rest, "statements/english/problem.tex": "\\begin{problem}{Max \\& Sum}{standard input}{standard output}{1.5 seconds}{256 megabytes}\n\nLegend.\n\n\\InputFile\nIn.\n\n\\OutputFile\nOut.\n\n\\Example\n\n\\begin{example}\n\\exmpfile{example.01}{example.01.a}%\n\\end{example}\n\n\\Note\nWhy.\n\n\\end{problem}\n" }).problems[0];
    expect(tex).toMatchObject({ title: "Max & Sum", prompt: "Legend.\n\n## 输入\n\nIn.\n\n## 输出\n\nOut.\n\n## 提示\n\nWhy." });
  });

  it("converts the standard checkers, and says so when a checker cannot be converted", () => {
    const withChecker = (checker: string) => read({ ...polygon, "problem.xml": problemXml({ checker, assets: "", tests: "", judging: "" }) }).problems[0];
    expect(withChecker("std::fcmp.cpp").comparison).toBe("trim-end");
    const own = withChecker("check.cpp");
    expect(own.comparison).toBe("tokens");
    expect(own.notes.join()).toContain("原题用自己的判题程序（check.cpp）");
    const judge = (checker: string, output: string, expected: string) => {
      const p = withChecker(checker);
      expect(p.comparison).toBe("checker");
      return spawnSync("node", ["-e", p.checker!.code], { input: `${JSON.stringify({ input: "", output, expected })}\n`, encoding: "utf8" }).stdout.split("\n")[0];
    };
    expect(judge("std::rcmp4.cpp", "0.33331 x\n", "0.33333 x")).toBe("AC");
    expect(judge("std::rcmp4.cpp", "100010", "100000")).toBe("AC");
    expect(judge("std::rcmp4.cpp", "0.34", "0.33333")).toBe("WA");
    expect(judge("std::rcmp4.cpp", "nan", "0.33333")).toBe("WA");
    expect(judge("std::rcmp4.cpp", "1", "1 2")).toBe("WA");
    expect(judge("std::nyesno.cpp", "Yes\nNO", "YES\nno\n")).toBe("AC");
    expect(judge("std::nyesno.cpp", "Yes", "NO")).toBe("WA");
    expect(judge("std::uncmp.cpp", "3 1 2", "1 2 3")).toBe("AC");
  });

  it("refuses interactive problems, and names file input", () => {
    const [p] = read({ ...polygon, "problem.xml": problemXml({ checker: "", assets: '<interactor><source path="files/i.cpp" type="cpp.g++17"/></interactor>', tests: "", judging: "" }) }).problems;
    expect(p).toMatchObject({ error: "交互题不支持", notes: [] });
    expect(read({ ...polygon, "problem.xml": problemXml().replace('input-file=""', 'input-file="in.txt"') }).problems[0].notes.join()).toContain("从文件读写数据");
  });

  it("finds every problem of a contest, also in nested ZIPs, and goes on past a broken one", async () => {
    const contest = zip({
      ...Object.fromEntries(Object.entries(polygon).map(([k, v]) => [`problems/b/${k}`, v])),
      "problems/a.zip": zip(polygon),
      "problems/c/problem.xml": "<problem><names>",
    });
    const { problems } = await readProblemFiles([new File([contest as BlobPart], "contest.zip")]);
    expect(problems.map((p) => [p.path, p.title, p.error?.split("：")[0]])).toEqual([
      ["contest.zip/problems/a", "Max & Sum", undefined],
      ["contest.zip/problems/b", "Max & Sum", undefined],
      ["contest.zip/problems/c", "c", "problem.xml 无法解析"],
    ]);
  });
});

const hydroStatement = `# 题目背景

给定 $n$ 个数，费用 \`$n\`。![图](file://pic.png)

## 输入格式

一行 $n$。

## 样例

\`\`\`input1
1 2
\`\`\`

\`\`\`output1
3
\`\`\`

\`\`\`input2
5 5
\`\`\`

\`\`\`output2
10
\`\`\`

## 提示

$1 \\leq n \\leq 10^5$
`;

describe("Hydro and ICPC packages", () => {
  it("read a Hydro export of several problems", () => {
    const { problems } = read({
      "P1000/problem.yaml": "pid: P1000\nowner: 2\ntitle: A+B 问题\ntag:\n  - 入门\n  - 数学\ndifficulty: 2\nnSubmit: 0\n",
      "P1000/problem_zh.md": hydroStatement, "P1000/problem_en.md": "English",
      "P1000/additional_file/pic.png": PNG,
      "P1000/testdata/config.yaml": "type: default\ntime: 1s\nmemory: 256m\nchecker_type: strict\n",
      "P1000/testdata/2.in": "3 4\n", "P1000/testdata/2.out": "7\n", "P1000/testdata/10.in": "1 1\n", "P1000/testdata/10.ans": "2\n", "P1000/testdata/1.in": "1 2\n", "P1000/testdata/1.out": "3\n",
      "P1000/testdata/std.py": "print(sum(map(int, input().split())))\n", "P1000/solution/1.md": "直接相加 $a+b$。",
      "P1001/problem.yaml": "pid: P1001\ntitle: 猜数\n", "P1001/problem.md": "交互", "P1001/testdata/config.yaml": "type: interactive\n",
    });
    expect(problems.map((p) => [p.externalId, p.error])).toEqual([["hydro:P1000", undefined], ["hydro:P1001", "交互题不支持"]]);
    const [p] = problems;
    expect(p).toMatchObject({ source: "hydro", title: "A+B 问题", tags: ["入门", "数学"], difficulty: "easy", timeLimitMs: 1000, memoryLimitMb: 256, comparison: "exact", language: "python", notes: [] });
    expect(p.prompt).toBe("# 题目背景\n\n给定 $n$ 个数，费用 `$n`。![图](file://pic.png)\n\n## 输入格式\n\n一行 $n$。\n\n## 提示\n\n$1 \\leq n \\leq 10^5$");
    // The examples of the statement; the test that is one of them is not there twice.
    expect(p.samples).toEqual([{ stdin: "1 2\n", expected: "3\n" }, { stdin: "5 5\n", expected: "10\n" }]);
    expect(p.hidden).toEqual([{ stdin: "3 4\n", expected: "7\n" }, { stdin: "1 1\n", expected: "2\n" }]);
    expect(p.answerMd).toBe("```python\nprint(sum(map(int, input().split())))\n```\n\n---\n\n直接相加 $a+b$。");
    expect(p.images).toEqual([{ target: "file://pic.png", name: "pic.png", bytes: PNG }]);
  });

  it("follow the files a Hydro configuration lists, and old statements kept as JSON", () => {
    const [p] = read({
      "problem.yaml": "title: T\n", "problem.md": JSON.stringify({ en: "English", zh: "中文题面" }),
      "testdata/config.yaml": "time: 20s\nmemory: 1g\nsubtasks:\n  - score: 50\n    cases:\n      - input: small.txt\n        output: small-ans.txt\n  - score: 50\n    cases:\n      - input: big.txt\n        output: big-ans.txt\n",
      "testdata/small.txt": "1\n", "testdata/small-ans.txt": "one\n", "testdata/big.txt": "9".repeat(CODING_LIMITS.caseChars * 4 + 1), "testdata/big-ans.txt": "x\n",
    }).problems;
    expect(p).toMatchObject({ prompt: "中文题面", externalId: null, timeLimitMs: 10_000, memoryLimitMb: 500, samples: [], hidden: [{ stdin: "1\n", expected: "one\n" }] });
    expect(p.notes).toEqual(["时间限制 20000 ms 超出范围，改为 10000 ms", "内存限制 1024 MB 超出范围，改为 500 MB", `1 个测试点太大（单个超过 ${CODING_LIMITS.caseChars} 字符），没有导入`]);
  });

  it("read the ICPC layout: samples and secret data, limits in seconds, tolerance flags", () => {
    const [p] = read({
      "hello/problem.yaml": "name:\n  en: Hello\nvalidation: default\nvalidator_flags: float_tolerance 1e-3\nlimits:\n  time_limit: 3\n  memory: 128\n",
      "hello/problem_statement/problem.en.tex": "\\problemname{Hello}\nSay $x^2$.\n\n\\section*{Input}\nNone.\n\n\\section*{Output}\nOne number.",
      "hello/data/sample/1.in": "2\n", "hello/data/sample/1.ans": "4\n", "hello/data/secret/a/3.in": "3\n", "hello/data/secret/a/3.ans": "9\n",
      "hello/submissions/accepted/sol.java": "class Main {}\n", "hello/submissions/wrong_answer/bad.py": "x",
    }).problems;
    expect(p).toMatchObject({ source: "icpc", externalId: "icpc:hello", title: "Hello", prompt: "Say $x^2$.\n\n## 输入\n\nNone.\n\n## 输出\n\nOne number.", timeLimitMs: 3000, memoryLimitMb: 128, comparison: "checker", language: "java", samples: [{ stdin: "2\n", expected: "4\n" }], hidden: [{ stdin: "3\n", expected: "9\n" }], notes: [] });
    expect(p.checker!.code).toContain("0.001");
  });

  it("keep within the limits for cases, with the number left out", () => {
    const files: Record<string, string> = { "problem.yaml": "title: Many\n", "problem.md": "x" };
    for (let i = 1; i <= CODING_LIMITS.cases + 5; i++) Object.assign(files, { [`testdata/${i}.in`]: `${i}\n`, [`testdata/${i}.out`]: `${i}\n` });
    const [p] = read(files).problems;
    expect(p.hidden).toHaveLength(CODING_LIMITS.cases);
    expect(p.hidden.at(-1)).toEqual({ stdin: "1000\n", expected: "1000\n" });
    expect(p.notes.join()).toContain("有 5 个没有导入");
  });

  it("say what is wrong with an archive", () => {
    expect(unzipPackage(strToU8("not a zip")).fatal).toBe("不是有效的 ZIP 压缩包。");
    expect(read({ "readme.md": "hi" }).fatal).toContain("没有找到题目");
    expect(read({ "problem.yaml": "title: [", "problem.md": "x" }).problems[0].error).toContain("problem.yaml 无法解析");
    const [none] = read({ "problem.yaml": "title: 只有 PDF\n", "problem_zh.pdf": "%PDF" }).problems;
    expect(none.prompt).toContain("请补充");
    expect(none.notes.join()).toMatch(/PDF.*没有测试数据|没有测试数据.*PDF/);
  });
});

describe("details", () => {
  it("limits with units", () => {
    expect([parseTime("1s"), parseTime("1500ms"), parseTime(2000), parseTime("0.5s"), parseTime("x"), parseTime(undefined)]).toEqual([1000, 1500, 2000, 500, null, null]);
    expect([parseMemory("256m"), parseMemory("256MiB"), parseMemory("1g"), parseMemory("262144k"), parseMemory("")]).toEqual([256, 256, 1024, 256, null]);
  });
  it("XML without its declarations, and refusing what does not close", () => {
    expect(parseXml('<!DOCTYPE a SYSTEM "x"><a k="1 &lt; 2"><!-- c --><b/><![CDATA[<raw>]]>&#65;</a>')).toMatchObject({ name: "a", attrs: { k: "1 < 2" }, text: "<raw>A", children: [{ name: "b" }] });
    expect(() => parseXml("<a><b></a>")).toThrow();
  });
  it("examples only from numbered blocks", () => {
    expect(takeSamples("```input\nx\n```\n\n```cpp\ny\n```")).toEqual({ prompt: "```input\nx\n```\n\n```cpp\ny\n```", samples: [] });
  });
  it("formulas as text, or as they were when there is no plain form", () => {
    expect(mathToText("\\frac{n(n+1)}{2} \\bmod 998\\,244\\,353")).toBe("(n(n+1))/2 mod 998 244 353");
    expect(mathToText("\\lfloor \\frac{a}{b} \\rfloor \\le \\sqrt{x+1}")).toBe("⌊a/b⌋ ≤ √(x+1)");
    expect(mathToText("\\overline{x}")).toBeNull();
    expect(plainMath("费用 \\$5，$\\overline{x}$，$a*b_i$\n\n```\n$x$\n```")).toBe("费用 \\$5，$\\overline{x}$，$a*b_i$\n\n```\n$x$\n```");
  });
  it("lists, tables and code of a TeX statement", () => {
    expect(texToMarkdown("\\begin{itemize}\n\\item one $a<b$;\n\\item \\it{two}\n\\end{itemize}")).toBe("- one $a<b$;\n- *two*");
    expect(texToMarkdown("\\begin{tabular}{|c|c|}\\hline\na & b \\\\ \\hline\n1 & 2 \\\\ \\hline\n\\end{tabular}")).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |");
    expect(texToMarkdown("\\begin{lstlisting}\nif (a < b) { x_1; }\n\\end{lstlisting}")).toBe("```\nif (a < b) { x_1; }\n```");
    expect(texToMarkdown("\\section*{Scoring}\nAll of $a*b$ * 2.")).toBe("### Scoring\n\nAll of $a*b$ \\* 2.");
    expect(texToMarkdown("``quoted'' --- 50\\% % comment\nof snake\\_case")).toBe("“quoted” — 50% \nof snake\\_case".replace(" \n", "\n"));
  });
});
