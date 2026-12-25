/**
 * Coding problems from other judges' packages (pure; runs in the browser, so a large archive is
 * never uploaded): Polygon (`problem.xml`), Hydro (`problem.yaml` + `testdata/`) and the ICPC /
 * Kattis layout (`problem.yaml` + `data/`). One ZIP may hold several problems, or ZIPs of them.
 */
import { unzipSync } from "fflate";
import { JSON_SCHEMA, load } from "js-yaml";
import { caseFileRole, naturalCompare, parseCaseFiles, type CaseFile } from "./coding-case-files";
import { casesBytes, CODING_LIMITS, type Checker, type CodingCase, type Comparison } from "./coding-task";
import type { CodingLanguage } from "./question-types";
import { mathAsText } from "./math";
import { plainMath, texToMarkdown } from "./tex-markdown";
import { LIMITS } from "./validation/limits";

export type PackageSource = "polygon" | "hydro" | "icpc";
export const SOURCE_LABEL: Record<PackageSource, string> = { polygon: "Polygon", hydro: "Hydro", icpc: "ICPC / Kattis" };
export type PackageImage = { target: string; name: string; bytes: Uint8Array };
export type PackageProblem = {
  /** Where it is in the archive. */
  path: string;
  source: PackageSource;
  externalId: string | null;
  title: string;
  prompt: string;
  answerMd: string;
  tags: string[];
  difficulty: "easy" | "medium" | "hard";
  sourceUrl: string;
  language: CodingLanguage;
  timeLimitMs: number;
  memoryLimitMb: number;
  comparison: Comparison;
  checker?: Checker;
  samples: CodingCase[];
  hidden: CodingCase[];
  images: PackageImage[];
  /** What was changed or left out, for the person importing it. */
  notes: string[];
  /** Why it cannot be a question here (interactive problems, …). */
  error?: string;
};

type Files = Map<string, Uint8Array | null>;
export const PACKAGE_ZIP_MAX_BYTES = 300 * 1024 * 1024;
const UNZIPPED_MAX_BYTES = 200 * 1024 * 1024;
const TEST_MAX_BYTES = CODING_LIMITS.caseChars * 4;
const TEXT_MAX_BYTES = 1024 * 1024;
const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;
/** Images of one problem travel to the site with it: at most so much together. */
const IMAGES_MAX_BYTES = 6 * 1024 * 1024;
const WANTED = /(^|\/)(problem\.xml|problem\.ya?ml|domjudge-problem\.ini)$|(^|\/)(statements?|statement-sections|problem_statement|tests|testdata|data|solutions?|submissions|additional_file|attachments)\/|(^|\/)problem[^/]*\.(md|tex)$/i;
const UNWANTED = /(^|\/)(__MACOSX|\.git)(\/|$)|\.(pdf|exe|jar|class|o|dvi|ps|doc|docx|zip|tar|gz|log|desc|html?|css|js\.map)$/i;

const utf8 = new TextDecoder("utf-8", { fatal: true });
function text(bytes: Uint8Array | null | undefined): string | null {
  if (!bytes) return null;
  try {
    return utf8.decode(bytes).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  } catch {
    try {
      // Statements written on Chinese Windows.
      return new TextDecoder("gb18030", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
    } catch {
      return null;
    }
  }
}

/** Unpacks the files a problem is read from; null stands for one that is too large. */
export function unzipPackage(zip: Uint8Array, prefix = "", budget = { left: UNZIPPED_MAX_BYTES }): { files: Files; fatal?: string } {
  const files: Files = new Map();
  const nested: string[] = [];
  try {
    const entries = unzipSync(zip, {
      filter: (f) => {
        if (f.name.endsWith("/")) return false;
        if (/\.zip$/i.test(f.name) && !prefix && !/(^|\/)(__MACOSX|testdata|tests|data|additional_file|attachments)\//.test(f.name)) {
          budget.left -= f.originalSize;
          if (budget.left < 0) throw new RangeError("too large");
          nested.push(f.name);
          return true;
        }
        if (UNWANTED.test(f.name) || !WANTED.test(f.name)) return false;
        const max = IMAGE.test(f.name) ? LIMITS.imageMaxBytes : /(^|\/)(tests|testdata|data)\//.test(f.name) ? TEST_MAX_BYTES : TEXT_MAX_BYTES;
        if (f.originalSize > max) {
          files.set(prefix + f.name.replace(/^\.\//, ""), null);
          return false;
        }
        budget.left -= f.originalSize;
        if (budget.left < 0) throw new RangeError("too large");
        return true;
      },
    });
    for (const [name, bytes] of Object.entries(entries)) {
      if (!nested.includes(name)) files.set(prefix + name.replace(/^\.\//, ""), bytes);
      else for (const [path, inner] of unzipPackage(bytes, `${prefix}${name.replace(/\.zip$/i, "")}/`, budget).files) files.set(path, inner);
    }
    return { files };
  } catch (e) {
    return { files, fatal: e instanceof RangeError ? "压缩包解压后超过 200 MB，请拆分后导入。" : "不是有效的 ZIP 压缩包。" };
  }
}

/** Every problem in the files of an archive, in the order of their folders. */
export function readProblemPackages(files: Files): { problems: PackageProblem[]; fatal?: string } {
  const roots = new Map<string, "polygon" | "yaml">();
  for (const path of files.keys()) {
    const m = /^(.*\/)?problem\.(xml|ya?ml)$/i.exec(path);
    if (m && (m[2].toLowerCase() === "xml" || !roots.has(m[1] ?? ""))) roots.set(m[1] ?? "", m[2].toLowerCase() === "xml" ? "polygon" : "yaml");
  }
  // A folder inside another problem's (its generated statements, say) is not a problem of its own.
  const dirs = [...roots.keys()].filter((d) => ![...roots.keys()].some((o) => o !== d && d.startsWith(o) && (o !== "" || roots.has("")))).sort(naturalCompare);
  if (!dirs.length) return { problems: [], fatal: "没有找到题目：需要 Polygon 的 problem.xml，或 Hydro、ICPC 题目包的 problem.yaml。" };
  const problems = dirs.map((dir) => {
    const own: Files = new Map([...files].filter(([p]) => p.startsWith(dir)).map(([p, b]) => [p.slice(dir.length), b]));
    const path = dir.replace(/\/$/, "") || "（根目录）";
    try {
      return roots.get(dir) === "polygon" ? readPolygon(own, path) : readYamlProblem(own, path);
    } catch (e) {
      return broken(path, roots.get(dir) === "polygon" ? "polygon" : "hydro", `${roots.get(dir) === "polygon" ? "problem.xml" : "problem.yaml"} 无法解析：${e instanceof Error ? e.message.split("\n")[0] : e}`);
    }
  });
  return { problems };
}

const blank = (path: string, source: PackageSource): PackageProblem => ({
  path, source, externalId: null, title: path.split("/").pop() || path, prompt: "", answerMd: "", tags: [], difficulty: "medium", sourceUrl: "", language: "cpp",
  timeLimitMs: 2000, memoryLimitMb: 250, comparison: "tokens", samples: [], hidden: [], images: [], notes: [],
});
const broken = (path: string, source: PackageSource, error: string): PackageProblem => ({ ...blank(path, source), error });

// ---------------------------------------------------------------------------
// What the formats share
// ---------------------------------------------------------------------------

const LANGUAGE_OF: [RegExp, CodingLanguage, string][] = [
  [/^(cpp|c\+\+|g\+\+|cc|cxx)/i, "cpp", "cpp"], [/^java(?!script)/i, "java", "java"], [/^(python|pypy|py)/i, "python", "python"], [/^(javascript|js|node)/i, "javascript", "js"],
  [/^(typescript|ts)/i, "typescript", "ts"], [/^(rust|rs)/i, "rust", "rust"], [/^go/i, "go", "go"], [/^(c|gcc)(\.|$)/i, "c", "c"],
];
const languageOf = (type: string) => LANGUAGE_OF.find(([re]) => re.test(type));

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Limits as the site can set them; a change is noted. */
function setLimits(p: PackageProblem, ms: number | null, mb: number | null) {
  if (ms && Number.isFinite(ms)) {
    p.timeLimitMs = Math.round(clamp(ms, 100, 10_000));
    if (p.timeLimitMs !== Math.round(ms)) p.notes.push(`时间限制 ${Math.round(ms)} ms 超出范围，改为 ${p.timeLimitMs} ms`);
  }
  if (mb && Number.isFinite(mb)) {
    p.memoryLimitMb = Math.floor(clamp(mb, 16, 500));
    // 512 MB is the usual limit elsewhere, and as good as 500.
    if (mb > 512 || mb < 16) p.notes.push(`内存限制 ${Math.round(mb)} MB 超出范围，改为 ${p.memoryLimitMb} MB`);
  }
}

/** Test data within the site's limits: too large ones are left out, and the rest as far as there is room. */
function setCases(p: PackageProblem, samples: CodingCase[], hidden: CodingCase[], tooLarge: number) {
  const small = (c: CodingCase) => c.stdin.length <= CODING_LIMITS.caseChars && c.expected.length <= CODING_LIMITS.caseChars;
  // The statement's examples are usually the first tests as well.
  const shown = new Set(samples.map((s) => s.stdin.trim()));
  const kept: CodingCase[] = samples.filter(small);
  p.samples = [...kept];
  let full = 0, bytes = casesBytes(kept);
  for (const c of hidden) {
    if (shown.has(c.stdin.trim())) continue;
    if (!small(c)) tooLarge++;
    else if (kept.length >= CODING_LIMITS.cases || bytes + casesBytes([c]) > CODING_LIMITS.totalBytes) full++;
    else {
      bytes += casesBytes([c]);
      kept.push(c);
      p.hidden.push(c);
    }
  }
  if (tooLarge) p.notes.push(`${tooLarge} 个测试点太大（单个超过 ${CODING_LIMITS.caseChars} 字符），没有导入`);
  if (full) p.notes.push(`测试数据超过 ${CODING_LIMITS.cases} 个或 ${CODING_LIMITS.totalBytes / 1_000_000} MB，有 ${full} 个没有导入`);
  const missing = kept.filter((c) => !c.expected).length;
  if (missing) p.notes.push(`${missing} 个用例没有期望输出，可以在编辑页用「用代码生成输出」补全`);
  if (!p.hidden.length && !p.samples.length) p.notes.push("没有测试数据，作答后只能自评");
}

/** Accepts numbers within an absolute or relative error, and anything else only if it is the same. */
const floatChecker = (eps: number): Checker => ({
  language: "javascript",
  code: `const { output, expected } = JSON.parse(require("fs").readFileSync(0, "utf8"));

// 允许 ${eps} 以内的绝对或相对误差
const a = output.trim().split(/\\s+/), b = expected.trim().split(/\\s+/);
const close = (x, y) => x === y || Math.abs(x - y) <= ${eps} * Math.max(1, Math.abs(y));
const bad = a.length !== b.length ? Math.min(a.length, b.length) : a.findIndex((x, i) => x !== b[i] && !close(Number(x), Number(b[i])));
console.log(bad < 0 ? "AC" : "WA");
if (bad >= 0) console.log(\`第 \${bad + 1} 项：期望 \${b[bad] ?? "（没有）"}，实际 \${a[bad] ?? "（没有）"}\`);
`,
});
const caseChecker: Checker = {
  language: "javascript",
  code: `const { output, expected } = JSON.parse(require("fs").readFileSync(0, "utf8"));

// 不区分大小写，逐项比较
const words = (s) => s.trim().toLowerCase().split(/\\s+/).join(" ");
console.log(words(output) === words(expected) ? "AC" : "WA");
`,
};
const unorderedChecker: Checker = {
  language: "javascript",
  code: `const { output, expected } = JSON.parse(require("fs").readFileSync(0, "utf8"));

// 各项的顺序不影响结果
const items = (s) => s.trim().split(/\\s+/).sort().join(" ");
console.log(items(output) === items(expected) ? "AC" : "WA");
`,
};

/** How answers are compared, from the name of a testlib checker; one of its own cannot be converted. */
function setChecker(p: PackageProblem, name: string) {
  const base = name.replace(/^std::/, "").replace(/^.*\//, "").replace(/\.(cpp|cc|dpr|pas)$/i, "").toLowerCase();
  const decide = (checker: Checker) => ((p.comparison = "checker"), (p.checker = checker));
  if (!base || ["wcmp", "lcmp", "hcmp", "ncmp", "icmp", "caseicmp", "casencmp", "casewcmp", "default"].includes(base)) return;
  if (base === "fcmp" || base === "strict") p.comparison = base === "fcmp" ? "trim-end" : "exact";
  else if (base === "yesno" || base === "nyesno") decide(caseChecker);
  else if (base === "uncmp") decide(unorderedChecker);
  else if (["rcmp4", "rcmp6", "rcmp9", "rcmp", "dcmp", "acmp", "rcmp3", "rcmp5"].includes(base)) decide(floatChecker({ rcmp3: 1e-3, rcmp4: 1e-4, rcmp5: 1e-5, rcmp9: 1e-9 }[base] ?? 1e-6));
  else p.notes.push(`原题用自己的判题程序（${name.replace(/^.*\//, "")}）判断答案，不能自动转换，现在按逐项比较；答案不唯一时请在编辑页改用「自定义判题程序」`);
}

const IMAGE_MD = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^\s)]+)([^)]*)\)/g;
/** The images a text shows that are in the package. */
function collectImages(p: PackageProblem, find: (name: string) => Uint8Array | null | undefined) {
  let bytes = 0, missing = 0;
  for (const m of [p.prompt, p.answerMd].join("\n").matchAll(IMAGE_MD)) {
    const target = m[2].replace(/^<|>$/g, "");
    if (/^(https?:|data:|\/)/i.test(target) || p.images.some((i) => i.target === target)) continue;
    let name = target.replace(/^file:\/\//, "").replace(/[?#].*$/, "").replace(/^\.?\//, "");
    try {
      name = decodeURIComponent(name);
    } catch {
      // A name with a bare percent sign.
    }
    const data = IMAGE.test(name) ? find(name) : null;
    if (!data || (bytes += data.byteLength) > IMAGES_MAX_BYTES) missing++;
    else p.images.push({ target, name: name.split("/").pop()!, bytes: data });
  }
  if (missing) p.notes.push(`${missing} 张图片没有导入（包里没有、格式不支持，或合计超过 6 MB）`);
}

const fence = (code: string, language: string) => {
  const ticks = "`".repeat(Math.max(3, ...[...code.matchAll(/^`{3,}/gm)].map((m) => m[0].length + 1)));
  return `${ticks}${language}\n${code.trimEnd()}\n${ticks}`;
};

function finish(p: PackageProblem): PackageProblem {
  if (p.error) return { ...p, notes: [], images: [] };
  p.title = p.title.trim().slice(0, LIMITS.titleMax);
  p.tags = [...new Set(p.tags.map((t) => t.trim()).filter((t) => t && t.length <= LIMITS.tagNameMax && !/[|,，]/.test(t)))].slice(0, LIMITS.tagsPerItem);
  if (p.externalId && p.externalId.length > LIMITS.externalIdMax) p.externalId = null;
  if (!p.prompt.trim()) {
    p.prompt = `${p.title}\n\n（题目包里没有可以读取的题面，请补充。）`;
    p.notes.push("没有可以读取的题面（可能只有 PDF），请在导入后补充");
  } else if (p.prompt.length > LIMITS.promptMax) p.error ??= `题面有 ${p.prompt.length} 字符，超过 ${LIMITS.promptMax} 的上限`;
  if (p.answerMd.length > LIMITS.markdownMax) {
    p.answerMd = "";
    p.notes.push("参考解答太长，没有导入");
  }
  return p;
}

// ---------------------------------------------------------------------------
// Polygon
// ---------------------------------------------------------------------------

type Xml = { name: string; attrs: Record<string, string>; children: Xml[]; text: string };
const entity = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, (whole, e: string) => {
    const named: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return named[e.toLowerCase()] ?? (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole);
  });

/** Elements, attributes and text: all that `problem.xml` uses. Declarations are skipped, never followed. */
export function parseXml(source: string): Xml {
  const root: Xml = { name: "", attrs: {}, children: [], text: "" };
  const stack = [root];
  for (const m of source.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (stack.length < 2 || top.name !== m[2]) throw new Error(`标签 ${m[2]} 不匹配`);
      stack.pop();
    } else if (m[3]) {
      const node: Xml = { name: m[3], attrs: Object.fromEntries([...m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1], entity(a[2] ?? a[3])])), children: [], text: "" };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6]) top.text += entity(m[6]);
  }
  if (stack.length !== 1 || root.children.length !== 1) throw new Error("文件不完整");
  return root.children[0];
}
const all = (node: Xml | undefined, path: string): Xml[] => path.split("/").reduce<Xml[]>((nodes, name) => nodes.flatMap((n) => n.children.filter((c) => c.name === name)), node ? [node] : []);
const one = (node: Xml | undefined, path: string): Xml | undefined => all(node, path)[0];

const PREFERRED = ["chinese", "english", "russian"];
const byPreference = (languages: string[]) => [...PREFERRED.filter((l) => languages.includes(l)), ...languages.filter((l) => !PREFERRED.includes(l))];

type Sections = { name?: string; legend?: string; input?: string; output?: string; notes?: string; interaction?: string; scoring?: string; tutorial?: string };
/** A statement's parts: from the JSON Polygon writes, its separate sections, or the whole `problem.tex`. */
function polygonStatement(files: Files, language: string): Sections | null {
  const json = text(files.get(`statements/${language}/problem-properties.json`));
  if (json) {
    try {
      const o = JSON.parse(json) as Record<string, unknown>;
      const pick = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
      if (pick("legend") !== undefined) return { name: pick("name"), legend: pick("legend"), input: pick("input"), output: pick("output"), notes: pick("notes"), interaction: pick("interaction"), scoring: pick("scoring"), tutorial: pick("tutorial") };
    } catch {
      // Falls through to the TeX sources.
    }
  }
  const section = (k: string) => text(files.get(`statement-sections/${language}/${k}.tex`)) ?? undefined;
  if (section("legend") !== undefined) return { name: section("name"), legend: section("legend"), input: section("input"), output: section("output"), notes: section("notes"), interaction: section("interaction"), scoring: section("scoring"), tutorial: section("tutorial") };
  const tex = text(files.get(`statements/${language}/problem.tex`));
  if (!tex) return null;
  const from = /\\begin\{problem\}(?:\s*\{(?:[^{}]|\{[^{}]*\})*\})*/.exec(tex);
  const body = tex.slice(from ? from.index + from[0].length : 0).replace(/\\end\{problem\}[\s\S]*$/, "").replace(/\\begin\{example[^}]*\}[\s\S]*?\\end\{example[^}]*\}/g, "");
  const parts = body.split(/^\s*\\(InputFile|OutputFile|Examples?|Notes?|Interaction|Scoring|Explanations?)\b.*$/m);
  const of = (re: RegExp) => parts.find((_, i) => i % 2 === 0 && i > 0 && re.test(parts[i - 1]));
  return { legend: parts[0], input: of(/^InputFile$/), output: of(/^OutputFile$/), notes: of(/^(Notes?|Explanations?)$/), interaction: of(/^Interaction$/), scoring: of(/^Scoring$/) };
}

function statementMarkdown(s: Sections): string {
  const part = (title: string, tex: string | undefined) => {
    const md = tex ? texToMarkdown(tex) : "";
    return md ? `## ${title}\n\n${md}` : "";
  };
  return [texToMarkdown(s.legend ?? ""), part("输入", s.input), part("输出", s.output), part("评分", s.scoring), part("提示", s.notes)].filter(Boolean).join("\n\n");
}

function readPolygon(files: Files, path: string): PackageProblem {
  const p = blank(path, "polygon");
  const xml = parseXml(text(files.get("problem.xml")) ?? "");
  const short = xml.attrs["short-name"] ?? "";
  p.externalId = short ? `polygon:${short}` : null;
  p.sourceUrl = /^https?:\/\//.test(xml.attrs.url ?? "") ? xml.attrs.url : "";
  const names = Object.fromEntries(all(xml, "names/name").map((n) => [n.attrs.language, n.attrs.value]));
  const languages = byPreference([...new Set([...all(xml, "statements/statement").map((s) => s.attrs.language), ...Object.keys(names)].filter(Boolean))]);
  let statement: Sections | null = null;
  for (const l of languages) if ((statement = polygonStatement(files, l))) {
    p.title = statement.name?.trim() ? mathAsText(texToMarkdown(statement.name)).replace(/\\/g, "") : (names[l] ?? short);
    p.prompt = statementMarkdown(statement);
    collect(l);
    break;
  }
  if (!statement) p.title = names[languages[0]] || short || p.title;
  function collect(language: string) {
    p.answerMd = statement!.tutorial?.trim() ? texToMarkdown(statement!.tutorial) : "";
    const dirs = [`statements/${language}/`, `statement-sections/${language}/`, "statements/", ""];
    collectImages(p, (name) => dirs.map((d) => files.get(d + name) ?? files.get(d + name.split("/").pop())).find(Boolean));
  }

  const judging = one(xml, "judging");
  const testset = all(judging, "testset").find((t) => t.attrs.name === "tests") ?? all(judging, "testset")[0];
  const number = (name: string) => Number(one(testset, name)?.text.trim()) || null;
  setLimits(p, number("time-limit"), (number("memory-limit") ?? 0) / 1024 / 1024 || null);
  if (judging?.attrs["input-file"] || judging?.attrs["output-file"]) p.notes.push("原题从文件读写数据，这里改为标准输入和标准输出");

  const rating = all(xml, "tags/tag").map((t) => /^\*(\d{3,4})$/.exec(t.attrs.value ?? "")?.[1]).find(Boolean);
  if (rating) p.difficulty = Number(rating) < 1400 ? "easy" : Number(rating) < 2000 ? "medium" : "hard";
  p.tags = all(xml, "tags/tag").map((t) => t.attrs.value ?? "").filter((t) => !t.startsWith("*"));

  // The main solution, or another accepted one in a language the site knows.
  const solutions = all(xml, "assets/solutions/solution").flatMap((s) => {
    const source = one(s, "source");
    const lang = languageOf(source?.attrs.type ?? "");
    const code = source && text(files.get(source.attrs.path));
    return lang && code ? [{ tag: s.attrs.tag, lang, code }] : [];
  });
  const best = solutions.find((s) => s.tag === "main") ?? solutions.find((s) => s.tag === "accepted");
  if (best) {
    p.language = best.lang[1];
    p.answerMd = [fence(best.code, best.lang[2]), p.answerMd].filter(Boolean).join("\n\n");
  }

  const pattern = (name: string, fallback: string) => one(testset, name)?.text.trim() || fallback;
  const place = (format: string, i: number) => format.replace(/%(?:0(\d+))?d/, (_, w?: string) => String(i).padStart(Number(w ?? 0), "0"));
  const input = pattern("input-path-pattern", "tests/%02d"), answer = pattern("answer-path-pattern", "tests/%02d.a");
  const tests = all(testset, "tests/test");
  const samples: CodingCase[] = [], hidden: CodingCase[] = [];
  let absent = 0, large = 0;
  tests.forEach((t, k) => {
    const at = place(input, k + 1), out = place(answer, k + 1);
    if (!files.has(at)) return void absent++;
    const stdin = text(files.get(at)), expected = text(files.get(out));
    if (stdin === null || (files.has(out) && expected === null)) return void large++;
    (t.attrs.sample === "true" ? samples : hidden).push({ stdin, expected: expected ?? "" });
  });
  setCases(p, samples, hidden, large);
  if (absent) p.notes.push(`${absent} 个测试点要运行生成器才有，包里没有；请在 Polygon 下载 Full（或 Linux / Windows）题目包`);
  if (one(xml, "assets/interactor")) p.error = "交互题不支持";
  setChecker(p, one(xml, "assets/checker")?.attrs.name ?? one(xml, "assets/checker/source")?.attrs.path ?? "");
  return finish(p);
}

// ---------------------------------------------------------------------------
// Hydro, ICPC / Kattis
// ---------------------------------------------------------------------------

type Yaml = Record<string, unknown>;
const yaml = (source: string | null): Yaml => {
  const v = source ? load(source, { schema: JSON_SCHEMA }) : null;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Yaml) : {};
};
/** A text, or the one of a `{ zh: …, en: … }` in the language wanted most. */
function localized(v: unknown): string {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (!v || typeof v !== "object" || Array.isArray(v)) return "";
  const o = v as Record<string, unknown>;
  const key = ["zh", "zh_CN", "zh-CN", "en", ...Object.keys(o)].find((k) => typeof o[k] === "string");
  return key ? (o[key] as string) : "";
}
const rankLanguage = (l: string) => (/^zh/i.test(l) ? 0 : l === "" ? 1 : /^en/i.test(l) ? 2 : 3);

export function parseTime(v: unknown): number | null {
  const m = /^\s*([\d.]+)\s*(ms|s|us)?\s*$/i.exec(String(v ?? ""));
  return m ? Number(m[1]) * ({ s: 1000, us: 0.001 }[(m[2] ?? "ms").toLowerCase()] ?? 1) : null;
}
export function parseMemory(v: unknown): number | null {
  const m = /^\s*([\d.]+)\s*([kmg]?)i?b?\s*$/i.exec(String(v ?? ""));
  return m ? Number(m[1]) * ({ k: 1 / 1024, g: 1024 }[m[2].toLowerCase()] ?? 1) : null;
}

const HYDRO_UNSUPPORTED: Record<string, string> = { interactive: "交互题", communication: "通信题", submit_answer: "提交答案题", objective: "客观题", remote_judge: "远程评测题" };

/** Examples written in the statement as ```input1 … ``` / ```output1 … ```: taken out, the site shows them itself. */
export function takeSamples(md: string): { prompt: string; samples: CodingCase[] } {
  const found = new Map<string, { stdin?: string; expected?: string }>();
  let prompt = md.replace(/^ {0,3}(`{3,}|~{3,})[ \t]*(input|output)[ \t]*(\d+)[^\n]*\n([\s\S]*?)^ {0,3}\1[ \t]*$\n?/gm, (_, _f, kind: string, n: string, body: string) => {
    found.set(n, { ...found.get(n), [kind === "input" ? "stdin" : "expected"]: body });
    return "\uE002\n";
  });
  // Headings that only stood above those examples go with them.
  for (let before = ""; before !== prompt; ) {
    before = prompt;
    prompt = prompt.replace(/^#{1,6}[^\n]*\n(?:[ \t]*\n)*(?=\uE002)/gm, "").replace(/\uE002\n(?:[ \t]*\n)*(?=\uE002)/g, "");
  }
  prompt = prompt.replace(/\uE002\n?/g, "").replace(/\n{3,}/g, "\n\n").trim();
  const samples = [...found.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).flatMap(([, s]) => (s.stdin !== undefined || s.expected !== undefined ? [{ stdin: s.stdin ?? "", expected: s.expected ?? "" }] : []));
  return { prompt, samples };
}

function readYamlProblem(files: Files, path: string): PackageProblem {
  const doc = yaml(text(files.get("problem.yaml") ?? files.get("problem.yml")));
  const icpc = [...files.keys()].some((f) => /^data\/(sample|secret)\//.test(f)) || (!doc.pid && !doc.title && !!doc.name);
  const p = blank(path, icpc ? "icpc" : "hydro");
  const pid = localized(doc.pid);
  p.externalId = pid ? `hydro:${pid}` : icpc && path !== "（根目录）" ? `icpc:${path.split("/").pop()}` : null;
  p.title = localized(doc.title) || localized(doc.name) || pid || p.title;
  p.tags = Array.isArray(doc.tag) ? doc.tag.map(String) : [];
  const level = Number(doc.difficulty);
  if (level > 0) p.difficulty = level <= 3 ? "easy" : level <= 6 ? "medium" : "hard";

  // The statement: Markdown (or TeX) in one of a few places, several languages as separate files.
  const statements = [...files.keys()]
    .map((f) => /^(?:statements?\/|problem_statement\/)?problem(?:[._]([A-Za-z_-]+))?\.(md|tex)$/.exec(f))
    .filter((m) => m !== null)
    .sort((a, b) => rankLanguage(a[1] ?? "") - rankLanguage(b[1] ?? "") || a[2].localeCompare(b[2]));
  let source = "", tex = false;
  for (const m of statements) if ((source = text(files.get(m[0])) ?? "").trim()) {
    tex = m[2] === "tex";
    break;
  }
  if (!source) source = localized(doc.content);
  // Older exports keep every language in one JSON object.
  if (/^\s*\{/.test(source) && !tex) try { source = localized(JSON.parse(source)) || source; } catch { /* Markdown that starts with a brace. */ }
  const { prompt, samples } = tex ? { prompt: icpcTex(source), samples: [] } : takeSamples(plainMath(source));
  p.prompt = prompt;

  const config = yaml(text(files.get("testdata/config.yaml") ?? files.get("testdata/config.yml")));
  const limits = (doc.limits ?? {}) as Yaml;
  const ini = Object.fromEntries((text(files.get("domjudge-problem.ini")) ?? "").split("\n").map((l) => l.split("=").map((x) => x.trim().replace(/^['"]|['"]$/g, ""))).filter((x) => x.length === 2));
  setLimits(p, parseTime(config.time) ?? (Number(limits.time_limit ?? doc.time_limit ?? ini.timelimit) * 1000 || null), parseMemory(config.memory) ?? (Number(limits.memory) || null));
  if (config.filename) p.notes.push("原题从文件读写数据，这里改为标准输入和标准输出");

  const kind = String(config.type ?? "default");
  if (HYDRO_UNSUPPORTED[kind]) p.error = `${HYDRO_UNSUPPORTED[kind]}不支持`;
  if (icpc && /interactive|multi-pass|submit-answer/.test(String(doc.type ?? "") + String(doc.validation ?? ""))) p.error = "交互题、提交答案题不支持";
  setChecker(p, checkerName(p, files, config, doc));

  const [shown, hidden, large] = testCases(files, config, icpc);
  setCases(p, samples.length ? samples : shown, samples.length ? [...shown, ...hidden] : hidden, large);
  p.answerMd = solution(p, files);
  collectImages(p, (name) => ["additional_file/", "statement/", "problem_statement/", "attachments/", "testdata/", ""].map((d) => files.get(d + name)).find(Boolean));
  return finish(p);
}

/** Kattis statements are bare TeX with `\section*{Input}` and a `\problemname`. */
const icpcTex = (tex: string) => texToMarkdown(tex.replace(/\\problemname\{(?:[^{}]|\{[^{}]*\})*\}/, "").replace(/\\(?:section|subsection)\*?\{\s*Input\s*\}/gi, "\\section{输入}").replace(/\\(?:section|subsection)\*?\{\s*Output\s*\}/gi, "\\section{输出}")).replace(/^### /gm, "## ");

function checkerName(p: PackageProblem, files: Files, config: Yaml, doc: Yaml): string {
  const type = String(config.checker_type ?? (config.checker ? "testlib" : "default"));
  if (config.checker) return typeof config.checker === "string" ? config.checker : String((config.checker as Yaml).file ?? "checker");
  if (type === "strict") return "strict";
  const flags = `${doc.validator_flags ?? ""} ${doc.validator_args ?? ""}`;
  const float = /float(?:_absolute|_relative)?_tolerance\s+([\d.eE+-]+)/.exec(flags);
  if (float && Number(float[1]) > 0) {
    p.comparison = "checker";
    p.checker = floatChecker(Number(float[1]));
  }
  return /custom/.test(String(doc.validation ?? "")) || [...files.keys()].some((f) => /^output_validators?\//.test(f)) ? "output_validator" : "";
}

/** Examples, other tests, and how many are too large: from the files' names, or as `config.yaml` lists them. */
function testCases(files: Files, config: Yaml, icpc: boolean): [CodingCase[], CodingCase[], number] {
  const under = (dir: string) => [...files.entries()].filter(([f]) => f.startsWith(dir)).map(([f, bytes]): CaseFile => ({ path: f.slice(dir.length), bytes }));
  const read = (list: CaseFile[]): [CodingCase[], number] => {
    const { cases } = parseCaseFiles(list.filter((f) => caseFileRole(f.path)));
    return [cases.filter((c) => !c.error).map((c) => ({ stdin: c.stdin, expected: c.expected ?? "" })), cases.filter((c) => c.error).length];
  };
  if (icpc) {
    const [samples, a] = read(under("data/sample/"));
    const [secret, b] = read(under("data/secret/"));
    return [samples, secret, a + b];
  }
  const listed = [config, ...(Array.isArray(config.subtasks) ? (config.subtasks as Yaml[]) : [])].flatMap((s) => (Array.isArray(s?.cases) ? (s.cases as Yaml[]) : [])).filter((c) => typeof c?.input === "string");
  if (listed.length) {
    const cases: CodingCase[] = [];
    let large = 0;
    const seen = new Set<string>();
    for (const c of listed) {
      const name = String(c.input);
      if (seen.has(name)) continue;
      seen.add(name);
      const input = files.get(`testdata/${name}`), output = c.output ? files.get(`testdata/${c.output}`) : undefined;
      if (input === null || output === null) large++;
      else if (input) cases.push({ stdin: text(input) ?? "", expected: text(output) ?? "" });
    }
    if (cases.length || large) return [[], cases, large];
  }
  const [cases, large] = read(under("testdata/"));
  return [[], cases, large];
}

/** Solutions: Hydro's `solution/*.md`, a `std.cpp` next to the data, or an accepted submission. */
function solution(p: PackageProblem, files: Files): string {
  const written = [...files.keys()].filter((f) => /^solutions?\/[^/]+\.md$/i.test(f)).sort(naturalCompare).map((f) => plainMath(text(files.get(f)) ?? "").trim()).filter(Boolean);
  const rank = (f: string) => LANGUAGE_OF.findIndex(([re]) => re.test(f.split(".").pop() ?? ""));
  const code = [...files.keys()].filter((f) => /^(?:submissions\/accepted\/|testdata\/(?:std|sol|solution|main)\.|solutions?\/)/i.test(f)).sort((a, b) => rank(a) - rank(b) || naturalCompare(a, b)).flatMap((f) => {
    const lang = languageOf(f.split(".").pop() ?? "");
    const body = lang && text(files.get(f));
    return lang && body ? [{ lang, body }] : [];
  })[0];
  if (code) p.language = code.lang[1];
  return [...(code ? [fence(code.body, code.lang[2])] : []), ...written].join("\n\n---\n\n");
}

/** Reads picked files: each a ZIP with one problem or several. */
export async function readProblemFiles(list: File[]): Promise<{ problems: PackageProblem[]; fatal?: string }> {
  const problems: PackageProblem[] = [];
  for (const file of list) {
    if (file.size > PACKAGE_ZIP_MAX_BYTES) return { problems: [], fatal: `${file.name} 超过 300 MB，请拆分后导入。` };
    const unzipped = unzipPackage(new Uint8Array(await file.arrayBuffer()));
    const read = unzipped.fatal ? { problems: [], fatal: unzipped.fatal } : readProblemPackages(unzipped.files);
    if (read.fatal) return { problems: [], fatal: list.length > 1 ? `${file.name}：${read.fatal}` : read.fatal };
    problems.push(...read.problems.map((q) => ({ ...q, path: q.path === "（根目录）" ? file.name : `${file.name}/${q.path}` })));
  }
  return { problems };
}

