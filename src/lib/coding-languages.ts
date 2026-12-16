/**
 * Programming languages for coding questions (pure; shared by server and browser). A question's
 * language is only its default: the learner may answer in any language here.
 */
import type { CodingLanguage } from "./question-types";
import type { CodingStyle } from "./coding-task";
import { FUNCTION_LANGUAGES, FUNCTION_TEMPLATE, supportsFunctionStyle } from "./coding-function";

export const LANGUAGE_LABEL: Record<CodingLanguage, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  java: "Java",
  go: "Go",
  cpp: "C++",
  c: "C",
  rust: "Rust",
  sql: "SQL",
  shell: "Shell",
  other: "其他",
};

/** Languages the in-browser runner executes (a Web Worker on the learner's device; SQL on an in-memory SQLite). */
export const BROWSER_LANGUAGES: readonly CodingLanguage[] = ["javascript", "typescript", "python", "sql"];

/** Where a submission is judged: the configured judge service, or the learner's browser. */
export type JudgeMode = "server" | "browser";

/** Languages the bundled judge executors support (services/judge). SQL and "other" are not judged. */
export const SERVER_LANGUAGES: readonly CodingLanguage[] = ["javascript", "typescript", "python", "java", "go", "cpp", "c", "rust", "shell"];

/**
 * Where answers in `language` to a question of `style` are judged, or null when they cannot be
 * (self-assessed). The judge service when it runs the language, otherwise the browser; SQL always
 * in the browser's sandboxed SQLite, never on a server.
 */
export function judgeRoute(mode: JudgeMode, language: string, serverLanguages: readonly string[] = SERVER_LANGUAGES, style: CodingStyle = "stdio"): JudgeMode | null {
  if (style === "sql" || language === "sql") return style === "sql" && language === "sql" ? "browser" : null;
  if (style === "function" && !supportsFunctionStyle(language)) return null;
  if (mode === "server" && serverLanguages.includes(language)) return "server";
  return (BROWSER_LANGUAGES as readonly string[]).includes(language) ? "browser" : null;
}

/** Whether answers in `language` can be judged in this mode (server mode also depends on the configured executors). */
export function canJudge(mode: JudgeMode, language: string, serverLanguages: readonly string[] = SERVER_LANGUAGES, style: CodingStyle = "stdio") {
  return judgeRoute(mode, language, serverLanguages, style) !== null;
}

/** Languages an answer can be written in for a question of this style. */
export function languagesFor(style: CodingStyle | undefined, all: readonly CodingLanguage[]): readonly CodingLanguage[] {
  if (style === "sql") return ["sql"];
  if (style === "function") return FUNCTION_LANGUAGES;
  return all;
}

export const STYLE_LABEL: Record<CodingStyle, string> = { stdio: "标准输入输出（ACM 模式）", function: "函数模式（核心代码）", sql: "SQL 查询" };

/** Starting point for a language: reads standard input, ready for the solution. */
export const LANGUAGE_TEMPLATE: Record<CodingLanguage, string> = {
  javascript: `const lines = require("fs").readFileSync(0, "utf8").trim().split("\\n");

`,
  typescript: `import * as fs from "fs";

const lines: string[] = fs.readFileSync(0, "utf8").trim().split("\\n");

`,
  python: `import sys


def main() -> None:
    data = sys.stdin.read().split()


if __name__ == "__main__":
    main()
`,
  java: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));

    }
}
`,
  go: `package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	reader := bufio.NewReader(os.Stdin)
	writer := bufio.NewWriter(os.Stdout)
	defer writer.Flush()

	var n int
	fmt.Fscan(reader, &n)
	fmt.Fprintln(writer, n)
}
`,
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
`,
  c: `#include <stdio.h>

int main(void) {

    return 0;
}
`,
  rust: `use std::io::{self, Read};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut it = input.split_ascii_whitespace();

}
`,
  sql: "-- 写一条查询；每个用例会在一个全新的内存数据库上运行\nSELECT\n",
  shell: `while read -r line; do
  :
done
`,
  other: "",
};

/** The code to start from: the question's starter in its own language, otherwise the template (of the question's style). */
export function starterFor(language: CodingLanguage, question: { language: CodingLanguage; starter: string; style?: CodingStyle }) {
  if (language === question.language && question.starter.trim()) return question.starter;
  return (question.style === "function" ? FUNCTION_TEMPLATE[language] : undefined) ?? LANGUAGE_TEMPLATE[language];
}
