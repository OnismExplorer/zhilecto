/**
 * Programming languages for coding questions (pure; shared by server and browser). A question's
 * language is only its default: the learner may answer in any language here.
 */
import type { CodingLanguage } from "./question-types";
import { DIALECT_LABEL, type CallRules, type CodingStyle } from "./coding-task";
import { FUNCTION_TEMPLATE, functionLanguages, supportsFunctionStyle } from "./coding-function";
import { exampleCall, signatureStarter, signatureText } from "./coding-signature";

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

/** Languages the in-browser runner executes (a Web Worker on the learner's device; SQL on SQLite or PostgreSQL in its memory). */
export const BROWSER_LANGUAGES: readonly CodingLanguage[] = ["javascript", "typescript", "python", "sql"];

/** Where a submission is judged: the configured judge service, or the learner's browser. */
export type JudgeMode = "server" | "browser";

/** Languages the bundled judge executors support (services/judge). "mysql" is not a language here: it runs SQL questions for MySQL. */
export const SERVER_LANGUAGES: readonly CodingLanguage[] = ["javascript", "typescript", "python", "java", "go", "cpp", "c", "rust", "shell"];
/** What the judge service calls the language of SQL questions for MySQL. */
export const MYSQL = "mysql";

/**
 * Where answers in `language` to a question are judged, or null when they cannot be
 * (self-assessed). The judge service when it runs the language, otherwise the browser. SQL runs in
 * the browser's sandbox, except for MySQL, which only the judge service has.
 */
export function judgeRoute(mode: JudgeMode, language: string, serverLanguages: readonly string[] = SERVER_LANGUAGES, question: CallRules | null = {}): JudgeMode | null {
  const style = question?.style ?? "stdio";
  if (style === "sql" || language === "sql") {
    if (style !== "sql" || language !== "sql") return null;
    return question?.sqlDialect !== "mysql" ? "browser" : mode === "server" && serverLanguages.includes(MYSQL) ? "server" : null;
  }
  if (style === "function" && !supportsFunctionStyle(language, question?.signature)) return null;
  if (mode === "server" && serverLanguages.includes(language)) return "server";
  return (BROWSER_LANGUAGES as readonly string[]).includes(language) ? "browser" : null;
}

/** Whether answers in `language` can be judged in this mode (server mode also depends on the configured executors). */
export function canJudge(mode: JudgeMode, language: string, serverLanguages: readonly string[] = SERVER_LANGUAGES, question: CallRules | null = {}) {
  return judgeRoute(mode, language, serverLanguages, question) !== null;
}

/** Languages an answer can be written in for a question of this kind. */
export function languagesFor(question: CallRules, all: readonly CodingLanguage[]): readonly CodingLanguage[] {
  if (question.style === "sql") return ["sql"];
  if (question.style === "function") return functionLanguages(question.signature);
  return all;
}

export const STYLE_LABEL: Record<CodingStyle, string> = { stdio: "标准输入输出（ACM 模式）", function: "函数模式（核心代码）", sql: "SQL 查询" };

/** How a question is answered and what its cases hold, for an AI prompt. */
export function answerForm({ style, signature, sqlDialect }: CallRules): string {
  if (style === "sql") return `SQL 题：答案是一条 ${DIALECT_LABEL[sqlDialect ?? "sqlite"]} 查询。每个用例的输入是建表和插入数据的 ${DIALECT_LABEL[sqlDialect ?? "sqlite"]} 语句（CREATE TABLE …; INSERT …;），在一个全新的空数据库中执行；期望输出是查询结果，每行一条记录，列之间用制表符分隔，空值写 NULL，不含列名。`;
  if (style !== "function") return "标准输入输出题：答案是完整程序，从标准输入读取用例的输入，把结果写到标准输出。";
  return signature
    ? `函数题：只写函数 ${signatureText(signature)}。每个用例的输入是一次调用，参数写成 JSON，例如 ${exampleCall(signature)}；期望输出是返回值的 JSON${signature.returns === "void" ? "（没有返回值：写第一个参数被原地修改后的 JSON）" : ""}。ListNode 写成数组，TreeNode 写成按层排列的数组，缺少的节点写 null。`
    : "函数题：只写题目要求的函数。每个用例的输入是一次调用，例如 twoSum([2, 7, 11, 15], 9)；期望输出是返回值的 JSON。";
}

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
  sql: "-- 写一条查询；每个用例会在一个全新的数据库上运行\nSELECT\n",
  shell: `while read -r line; do
  :
done
`,
  other: "",
};

/** The code to start from: the question's starter in its own language, otherwise the function it asks for, or the template of its style. */
export function starterFor(language: CodingLanguage, question: { language: CodingLanguage; starter: string } & CallRules) {
  if (language === question.language && question.starter.trim()) return question.starter;
  const typed = question.style === "function" && question.signature ? signatureStarter(language, question.signature) : null;
  if (typed) return typed;
  return (question.style === "function" ? FUNCTION_TEMPLATE[language] : undefined) ?? LANGUAGE_TEMPLATE[language];
}
