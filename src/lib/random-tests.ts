/** Random test data (随机数据与对拍): a generator program reads a seed and prints one input. Pure. */
import type { CodingStyle } from "./coding-task";
import type { Signature, ValueType } from "./coding-signature";
import type { CodingLanguage } from "./question-types";

/** Languages a generator can be written in: each has a template that reads the seed. */
export const GENERATOR_LANGUAGES = ["python", "javascript", "typescript", "cpp", "java", "go"] as const satisfies readonly CodingLanguage[];
export type GeneratorLanguage = (typeof GENERATOR_LANGUAGES)[number];
/** With a signature the arguments can be of any type: the languages that print those as they are written in a case. */
export const generatorLanguages = (signature?: Signature): readonly GeneratorLanguage[] => (signature ? GENERATOR_LANGUAGES.filter((l) => l === "python" || l === "javascript" || l === "typescript") : GENERATOR_LANGUAGES);
export const RANDOM_COUNTS = [10, 50, 100, 200] as const;
export const STRESS_ROUNDS = [50, 200, 500, 1000] as const;

export const seedStdin = (seed: number) => `${seed}\n`;
export const seedsFrom = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i);

/** The function a case calls (`twoSum([2, 7], 9)`), for the generator of a question in function style. */
export const calledFunction = (stdin: string | undefined) => /^\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/.exec(stdin ?? "")?.[1] ?? "solve";

const HEAD = "从标准输入读一个种子（1、2、3…），打印一组输入数据。同一个种子要得到同样的数据";
const SMALL = "前几组小一些，出错时容易看懂";

const JS = (read: string, typed: boolean, body: string) => `// ${HEAD}
${read}
let state = seed;
const random = ()${typed ? ": number" : ""} => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a${typed ? ": number" : ""}, b${typed ? ": number" : ""}) => a + Math.floor(random() * (b - a + 1));

const n = int(1, Math.min(10, seed + 1)); // ${SMALL}
const nums = Array.from({ length: n }, () => int(-100, 100));
${body}
`;

/** An expression that makes a random value of a type (`n`: how long lists and text get). */
function randomValue(python: boolean, type: string): string {
  if (type === "ListNode" || type === "TreeNode") return randomValue(python, "int[]");
  if (type.endsWith("[]")) {
    const item = randomValue(python, type.slice(0, -2) as ValueType);
    return python ? `[${item} for _ in range(n)]` : `Array.from({ length: n }, () => ${item})`;
  }
  const letter = python ? 'random.choice("abc")' : '"abc"[int(0, 2)]';
  if (type === "double") return python ? "round(random.uniform(-100, 100), 2)" : "int(-10000, 10000) / 100";
  if (type === "bool") return python ? "random.random() < 0.5" : "random() < 0.5";
  if (type === "char") return letter;
  if (type === "string") return python ? `"".join(${letter} for _ in range(n))` : `Array.from({ length: n }, () => ${letter}).join("")`;
  return python ? "random.randint(-100, 100)" : "int(-100, 100)";
}

/** A generator to start from: an array of numbers (or the arguments of the question's signature), printed the way this kind of question is fed. */
export function generatorTemplate(language: GeneratorLanguage, style: CodingStyle = "stdio", sample?: string, signature?: Signature): string {
  if (style === "function" && signature && generatorLanguages(signature).includes(language)) {
    const args = (python: boolean) => signature.params.map((p) => `    ${randomValue(python, p.type)},${python ? `  # ${p.name}` : ` // ${p.name}`}\n`).join("");
    if (language === "python") return `# ${HEAD}\nimport json\nimport random\n\nseed = int(input())\nrandom.seed(seed)\n\nn = random.randint(1, min(10, seed + 1))  # ${SMALL}\nargs = [\n${args(true)}]\nprint(f"${signature.name}({', '.join(json.dumps(a) for a in args)})")\n`;
    const script = generatorTemplate(language);
    return `${script.slice(0, script.indexOf("const nums"))}const args = [\n${args(false).replace(/^ {4}/gm, "  ")}];\nconsole.log(\`${signature.name}(\${args.map((a) => JSON.stringify(a)).join(", ")})\`);\n`;
  }
  const fn = calledFunction(sample);
  if (language === "python") {
    const body =
      style === "function"
        ? `print(f"${fn}({json.dumps(nums)})")`
        : style === "sql"
          ? `print("CREATE TABLE t (id INTEGER, value INTEGER);")\nfor i, x in enumerate(nums, 1):\n    print(f"INSERT INTO t VALUES ({i}, {x});")`
          : `print(n)\nprint(*nums)`;
    return `# ${HEAD}
import ${style === "function" ? "json\nimport " : ""}random

seed = int(input())
random.seed(seed)

n = random.randint(1, min(10, seed + 1))  # ${SMALL}
nums = [random.randint(-100, 100) for _ in range(n)]
${body}
`;
  }
  if (language === "javascript" || language === "typescript") {
    const body =
      style === "function"
        ? `console.log(\`${fn}(\${JSON.stringify(nums)})\`);`
        : style === "sql"
          ? `console.log("CREATE TABLE t (id INTEGER, value INTEGER);");\nnums.forEach((x, i) => console.log(\`INSERT INTO t VALUES (\${i + 1}, \${x});\`));`
          : `console.log(n);\nconsole.log(nums.join(" "));`;
    return language === "javascript"
      ? JS(`const seed = Number(require("fs").readFileSync(0, "utf8"));`, false, body)
      : JS(`import * as fs from "fs";\n\nconst seed = Number(fs.readFileSync(0, "utf8"));`, true, body);
  }
  const open = style === "function" ? `${fn}([` : "", close = style === "function" ? "])" : "", gap = style === "function" ? ", " : " ";
  const sql = style === "sql";
  if (language === "cpp") {
    return `// ${HEAD}
#include <bits/stdc++.h>
using namespace std;

int main() {
    unsigned seed;
    cin >> seed;
    mt19937 rng(seed);
    auto random = [&](int a, int b) { return a + (int)(rng() % (unsigned)(b - a + 1)); };

    int n = random(1, min(10u, seed + 1));  // ${SMALL}
${sql ? `    cout << "CREATE TABLE t (id INTEGER, value INTEGER);\\n";
    for (int i = 1; i <= n; i++) cout << "INSERT INTO t VALUES (" << i << ", " << random(-100, 100) << ");\\n";` : `    cout << ${style === "function" ? `"${open}"` : `n << "\\n"`};
    for (int i = 0; i < n; i++) cout << (i ? "${gap}" : "") << random(-100, 100);
    cout << "${close}\\n";`}
}
`;
  }
  if (language === "java") {
    return `// ${HEAD}
import java.util.*;

public class Main {
    static Random rng;

    static int random(int a, int b) {
        return a + rng.nextInt(b - a + 1);
    }

    public static void main(String[] args) {
        long seed = new Scanner(System.in).nextLong();
        rng = new Random(seed * 1000003);

        int n = random(1, (int) Math.min(10, seed + 1)); // ${SMALL}
${sql ? `        System.out.println("CREATE TABLE t (id INTEGER, value INTEGER);");
        for (int i = 1; i <= n; i++) System.out.println("INSERT INTO t VALUES (" + i + ", " + random(-100, 100) + ");");` : `        StringJoiner nums = new StringJoiner("${gap}");
        for (int i = 0; i < n; i++) nums.add(String.valueOf(random(-100, 100)));
        System.out.println(${style === "function" ? `"${open}" + nums + "${close}"` : `n + "\\n" + nums`});`}
    }
}
`;
  }
  return `// ${HEAD}
package main

import (
	"fmt"
	"math/rand"
)

func main() {
	var seed int64
	fmt.Scan(&seed)
	rng := rand.New(rand.NewSource(seed))
	random := func(a, b int) int { return a + rng.Intn(b-a+1) }

	limit := 10 // ${SMALL}
	if seed < 9 {
		limit = int(seed) + 1
	}
	n := random(1, limit)
${sql ? `	fmt.Println("CREATE TABLE t (id INTEGER, value INTEGER);")
	for i := 1; i <= n; i++ {
		fmt.Printf("INSERT INTO t VALUES (%d, %d);\\n", i, random(-100, 100))
	}` : `	fmt.Print(${style === "function" ? `"${open}"` : `n, "\\n"`})
	for i := 0; i < n; i++ {
		if i > 0 {
			fmt.Print("${gap}")
		}
		fmt.Print(random(-100, 100))
	}
	fmt.Println("${close}")`}
}
`;
}

/** Inputs worth keeping: not empty, not too long, and neither there already nor twice among themselves. */
export function freshInputs<T extends { input: string }>(made: T[], existing: Iterable<string>, maxChars: number): { fresh: T[]; repeated: number; tooLong: number; empty: number } {
  const seen = new Set(existing);
  const out = { fresh: [] as T[], repeated: 0, tooLong: 0, empty: 0 };
  for (const m of made) {
    if (!m.input.trim()) out.empty++;
    else if (m.input.length > maxChars) out.tooLong++;
    else if (seen.has(m.input)) out.repeated++;
    else {
      seen.add(m.input);
      out.fresh.push(m);
    }
  }
  return out;
}
