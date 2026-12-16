/**
 * Creates the starter official banks (题库广场 / first-run setup) from the privacy-free fixtures,
 * owned by an administrator. Banks that already exist (same name, official) are left alone, so it
 * can be run again safely. Administrators can then edit them, add questions or create more in /banks.
 *   npm run db:seed-official -- [--email admin@example.com]   (default: the first administrator)
 */
import { readFile } from "node:fs/promises";
import Module from "node:module";
import path from "node:path";
import { parseArgs } from "node:util";
import { closeDb, withAdmin, withUser } from "../src/lib/db/core";
import { parseQuestionCsv } from "../src/features/import-export/csv";

// The bank service is server-only code; outside Next.js its "server-only" marker resolves to the
// package's empty module instead of throwing.
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request, ...rest) {
  return request === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : resolve.call(this, request, ...rest);
};

/** Starter banks: name, direction, description and the fixture topics they collect. */
const BANKS = [
  { name: "前端基础", category: "前端", description: "JavaScript、浏览器与前端框架的高频面试题。", topics: ["JavaScript", "浏览器", "前端框架"] },
  { name: "计算机基础", category: "计算机基础", description: "计算机网络与操作系统的核心概念。", topics: ["计算机网络", "操作系统"] },
  { name: "后端与数据库", category: "后端", description: "数据库原理与系统设计的常见问题。", topics: ["数据库", "系统设计"] },
];

async function main() {
  const { createBank, saveBankQuestion, setBankOfficial } = await import("../src/features/banks/service");
  const { values } = parseArgs({ args: process.argv.slice(2), options: { email: { type: "string" } } });
  const [admin] = await withAdmin((tx) =>
    values.email
      ? tx<{ id: string }[]>`
          SELECT u.id FROM users u JOIN system_administrators a ON a.user_id = u.id WHERE lower(u.email) = ${values.email!.toLowerCase()}`
      : tx<{ id: string }[]>`
          SELECT u.id FROM users u JOIN system_administrators a ON a.user_id = u.id WHERE u.disabled_at IS NULL ORDER BY u.created_at LIMIT 1`,
  );
  if (!admin) throw new Error(values.email ? `${values.email} is not an administrator` : "no administrator yet (the first account becomes one)");

  const root = path.join(process.cwd(), "fixtures");
  const rows = (
    await Promise.all(
      ["questions-sample.csv", "questions-types-sample.csv"].map(async (f) => {
        const p = parseQuestionCsv(await readFile(path.join(root, f), "utf8"));
        if (p.fatal || p.errors.length) throw new Error(`fixture ${f} invalid: ${p.fatal ?? JSON.stringify(p.errors)}`);
        return p.rows;
      }),
    )
  ).flat();

  await withUser(admin.id, async (tx) => {
    for (const spec of BANKS) {
      const [existing] = await tx`SELECT id FROM banks WHERE official AND name = ${spec.name}`;
      if (existing) {
        console.log(`exists: ${spec.name}`);
        continue;
      }
      const bank = await createBank(tx, admin.id, { name: spec.name, description: spec.description });
      const mine = rows.filter((r) => spec.topics.includes(r.topic));
      for (const r of mine) {
        await saveBankQuestion(tx, bank.id, {
          type: r.type,
          prompt: r.prompt,
          options: r.options,
          answerKey: r.answerKey,
          keyPointsMd: r.keyPointsMd,
          answerMd: r.answerMd,
          pitfallsMd: "",
          difficulty: r.difficulty,
          topicName: r.topic,
          tagNames: r.tags.slice(0, 10),
        });
      }
      await setBankOfficial(tx, bank.id, { official: true, category: spec.category });
      console.log(`created: ${spec.name} (${mine.length} questions)`);
    }
  });
  await closeDb();
}

void main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await closeDb();
  process.exit(1);
});
