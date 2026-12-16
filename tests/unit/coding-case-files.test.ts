import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { answerCode, caseFileRole, casesZip, parseCaseFiles, readCaseFiles, referenceCode, unzipCaseFiles } from "@/lib/coding-case-files";

const file = (path: string, text: string) => ({ path, bytes: strToU8(text) });

describe("coding test data files", () => {
  it("recognises the usual judge layouts and ignores other files", () => {
    expect(caseFileRole("1.in")).toEqual({ key: "1", role: "in" });
    expect(caseFileRole("data/1.ans")).toEqual({ key: "data/1", role: "out" });
    expect(caseFileRole("input1.txt")).toEqual({ key: "1", role: "in" });
    expect(caseFileRole("output_1.txt")).toEqual({ key: "1", role: "out" });
    expect(caseFileRole("big-in.txt")).toEqual({ key: "big", role: "in" });
    expect(caseFileRole("index.txt")).toBeNull();
    expect(caseFileRole("README.md")).toBeNull();
  });

  it("pairs inputs with outputs in natural order and normalises text", () => {
    const parsed = parseCaseFiles([
      file("10.in", "10\n"), file("10.out", "100\n"),
      file("2.in", "﻿2\r\n"), file("2.ans", "4\r\n"),
      file("3.in", "3\n"),
      file("4.out", "16\n"),
      file("notes.md", "#"),
    ]);
    expect(parsed.cases).toEqual([
      { name: "2", stdin: "2\n", expected: "4\n" },
      { name: "3", stdin: "3\n", expected: null },
      { name: "10", stdin: "10\n", expected: "100\n" },
    ]);
    expect(parsed.skipped.map((s) => s.reason)).toEqual(["不是测试数据文件", "没有对应的输入文件"]);
    expect(parseCaseFiles([file("a.out", "1")]).fatal).toBeTruthy();
  });

  it("marks cases that are too large or not UTF-8 instead of importing them", () => {
    const parsed = parseCaseFiles([file("1.in", "x".repeat(65537)), { path: "2.in", bytes: new Uint8Array([0xff, 0xfe, 0x00]) }, { path: "3.in", bytes: null }]);
    expect(parsed.cases.map((c) => c.error)).toEqual(["超过 65536 字符", "不是 UTF-8 文本", "超过 65536 字符"]);
  });

  it("round-trips exported test data through a ZIP and skips OS metadata", async () => {
    const zip = casesZip([{ stdin: "1 2\n", expected: "3\n" }, { stdin: "5 5\n", expected: "10\n" }]);
    const { files } = unzipCaseFiles(zip);
    expect(parseCaseFiles(files).cases).toEqual([
      { name: "1", stdin: "1 2\n", expected: "3\n" },
      { name: "2", stdin: "5 5\n", expected: "10\n" },
    ]);
    const withJunk = zipSync({ "tests/1.in": strToU8("1"), "tests/1.out": strToU8("1"), "__MACOSX/tests/._1.in": strToU8("x"), "tests/.DS_Store": strToU8("x") });
    expect(unzipCaseFiles(withJunk).files.map((f) => f.path).sort()).toEqual(["tests/1.in", "tests/1.out"]);
    expect(unzipCaseFiles(strToU8("not a zip")).fatal).toBe("不是有效的 ZIP 压缩包。");
    const picked = await readCaseFiles([new File([zip as BlobPart], "cases.zip"), new File(["7\n"], "3.in")]);
    expect(picked.cases.map((c) => c.name)).toEqual(["1", "2", "3"]);
  });

  it("takes the generator code from the reference answer's first runnable code block", () => {
    expect(referenceCode("思路……\n\n```java\nclass Main {}\n```\n\n```py\nprint(1)\n```\n", "java")).toEqual({ language: "python", code: "print(1)" });
    expect(referenceCode("```ts\nconsole.log(1)\n```", "python").language).toBe("typescript");
    expect(referenceCode("没有代码", "javascript")).toMatchObject({ language: "javascript", code: expect.stringContaining("readFileSync") });
    expect(referenceCode("", "cpp").language).toBe("python");
    // With a judge service, any language it runs.
    const judged = ["javascript", "typescript", "python", "java", "cpp"] as const;
    expect(referenceCode("```c++\nint main(){}\n```\n```py\nprint(1)\n```", "java", judged)).toEqual({ language: "cpp", code: "int main(){}" });
    expect(referenceCode("没有代码", "java", judged)).toMatchObject({ language: "java", code: expect.stringContaining("public class Main") });
    expect(answerCode("```rust\nfn main(){}\n```", judged)).toBeNull();
  });
});
