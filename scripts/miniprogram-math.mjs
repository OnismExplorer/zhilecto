// Writes miniprogram/utils/math-text.js from src/lib/math-text.ts (the mini program has no bundler).
// tests/unit/miniprogram.test.ts fails when the two differ.
import { readFileSync, writeFileSync } from "node:fs";
import { transform } from "sucrase";

const { code } = transform(readFileSync("src/lib/math-text.ts", "utf8"), { transforms: ["typescript", "imports"] });
writeFileSync("miniprogram/utils/math-text.js", `// Generated from src/lib/math-text.ts by scripts/miniprogram-math.mjs.\n${code}`);
