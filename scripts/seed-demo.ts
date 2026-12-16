/**
 * Seeds an isolated demo account with the privacy-free fixtures (20 open questions, 8 questions
 * of the other types, 3 knowledge items with links). Refuses to touch an account that already has content.
 *   npm run db:seed -- [--email demo@zhilecto.app] [--password zhilecto-demo]
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { hashPassword } from "../src/lib/auth/password";
import { closeDb, withAdmin } from "../src/lib/db/core";
import { parseQuestionCsv } from "../src/features/import-export/csv";
import { parseMarkdownKnowledge } from "../src/features/import-export/markdown";

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { email: { type: "string", default: "demo@zhilecto.app" }, password: { type: "string", default: "zhilecto-demo" } },
  });
  const root = path.join(process.cwd(), "fixtures");
  const email = values.email!.toLowerCase();
  let [user] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE lower(email) = ${email}`);
  if (!user) {
    const hash = await hashPassword(values.password!);
    [user] = await withAdmin((tx) => tx<{ id: string }[]>`
      INSERT INTO users (email, password_hash, display_name) VALUES (${email}, ${hash}, '演示') RETURNING id`);
    console.log(`created demo user ${email}`);
  }
  const csvFiles = ["questions-sample.csv", "questions-types-sample.csv"];
  const parsed = await Promise.all(csvFiles.map(async (f) => parseQuestionCsv(await readFile(path.join(root, f), "utf8"))));
  for (const p of parsed) if (p.fatal || p.errors.length) throw new Error(`fixture CSV invalid: ${p.fatal ?? JSON.stringify(p.errors)}`);
  const csv = { rows: parsed.flatMap((p) => p.rows) };
  const links = JSON.parse(await readFile(path.join(root, "links.json"), "utf8")) as Record<string, string[]>;
  const files = (await readdir(path.join(root, "knowledge"))).filter((f) => f.endsWith(".md")).sort();
  const docs = await Promise.all(
    files.map(async (f) => ({ file: f, k: parseMarkdownKnowledge(f, await readFile(path.join(root, "knowledge", f), "utf8")) })),
  );
  const topicFor: Record<string, string> = { "http-cache.md": "计算机网络", "tcp-connection.md": "计算机网络", "js-event-loop.md": "JavaScript" };

  await withAdmin(async (tx) => {
    await tx`INSERT INTO profiles (owner_id) VALUES (${user.id}) ON CONFLICT DO NOTHING`;
    const [{ n }] = await tx<{ n: number }[]>`
      SELECT (SELECT count(*) FROM questions WHERE owner_id = ${user.id}) + (SELECT count(*) FROM knowledge_items WHERE owner_id = ${user.id}) AS n`;
    if (Number(n) > 0) {
      console.log("account already has content; nothing seeded");
      return;
    }
    const topicId = async (name: string) => {
      if (!name) return null;
      const [t] = await tx<{ id: string }[]>`
        INSERT INTO topics (owner_id, name) VALUES (${user.id}, ${name})
        ON CONFLICT (owner_id, lower(name)) DO UPDATE SET name = topics.name RETURNING id`;
      return t.id;
    };
    const tagId = async (name: string) => {
      const [t] = await tx<{ id: string }[]>`
        INSERT INTO tags (owner_id, name) VALUES (${user.id}, ${name})
        ON CONFLICT (owner_id, lower(name)) DO UPDATE SET name = tags.name RETURNING id`;
      return t.id;
    };
    const byExternal = new Map<string, string>();
    for (const [i, r] of csv.rows.entries()) {
      // Staggered creation times keep the fixture order for "new question" queues.
      const createdAt = new Date(tx.now.getTime() - (csv.rows.length - i) * 60_000);
      const [q] = await tx<{ id: string }[]>`
        INSERT INTO questions (owner_id, topic_id, external_id, type, prompt, options, answer_key, key_points_md, answer_md, difficulty,
          source_note, created_at, updated_at)
        VALUES (${user.id}, ${await topicId(r.topic)}, ${r.externalId}, ${r.type}, ${r.prompt}, ${r.options ? tx.json(r.options) : null},
          ${r.answerKey ? tx.json(r.answerKey) : null}, ${r.keyPointsMd}, ${r.answerMd}, ${r.difficulty},
          ${r.sourceNote}, ${createdAt}, ${createdAt})
        RETURNING id`;
      byExternal.set(r.externalId!, q.id);
      for (const t of r.tags) {
        await tx`INSERT INTO question_tags (owner_id, question_id, tag_id) VALUES (${user.id}, ${q.id}, ${await tagId(t)})`;
      }
    }
    for (const { file, k } of docs) {
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO knowledge_items (owner_id, topic_id, title, summary, body_md)
        VALUES (${user.id}, ${await topicId(topicFor[file] ?? "")}, ${k.title}, ${k.summary}, ${k.bodyMd}) RETURNING id`;
      for (const ext of links[file] ?? []) {
        const qid = byExternal.get(ext);
        if (qid) await tx`INSERT INTO question_knowledge (owner_id, question_id, knowledge_id) VALUES (${user.id}, ${qid}, ${row.id})`;
      }
    }
    console.log(`seeded ${csv.rows.length} questions and ${files.length} knowledge items for ${email}`);
  }, user.id);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
