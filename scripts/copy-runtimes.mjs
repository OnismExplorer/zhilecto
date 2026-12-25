// Copies the in-browser runtimes from node_modules into public/, so coding answers can be judged
// in the learner's browser without a third-party CDN: Python (Pyodide) and SQLite (sql.js, for SQL
// questions — an in-memory database in a worker, never the site's own database).
// Runs after `npm install` and before `npm run dev` / `npm run build`; the files are not committed.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function copy(pkg, name, from, files) {
  // Its main entry's folder is found first: some packages do not export package.json.
  let root = dirname(require.resolve(pkg));
  while (!existsSync(join(root, "package.json"))) root = dirname(root);
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const target = join(process.cwd(), "public", "runtimes", name, version);
  if (files.every((f) => existsSync(join(target, f)))) return;
  mkdirSync(target, { recursive: true });
  for (const f of files) copyFileSync(join(root, from, f), join(target, f));
  console.log(`copied ${pkg} ${version} to public/runtimes/${name}/${version}`);
}

copy("pyodide", "pyodide", "", ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]);
copy("sql.js", "sqljs", "dist", ["sql-wasm.js", "sql-wasm.wasm"]);
// Reading PDFs (导入 → 文档): the worker, and the tables that turn the codes of Chinese, Japanese and Korean fonts into text.
const cmaps = readdirSync(join(dirname(require.resolve("pdfjs-dist/package.json")), "cmaps")).filter((f) => f.endsWith(".bcmap"));
copy("pdfjs-dist", "pdfjs", "cmaps", cmaps);
copy("pdfjs-dist", "pdfjs", "legacy/build", ["pdf.worker.min.mjs"]);
