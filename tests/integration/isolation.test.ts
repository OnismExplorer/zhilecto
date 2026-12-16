import { describe, expect, it } from "vitest";
import { dbErrorKind, dialect, system, withUser } from "@/lib/db";
import { createKnowledge } from "@/features/knowledge/service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { createQuestion, getQuestion, listQuestions, setArchived, updateQuestion } from "@/features/questions/service";
import { exportBackup } from "@/features/import-export/backup-service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("row level security between two accounts", () => {
  it("one user cannot read, modify, link or export another user's content", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const { id: qid } = await withUser(alice, (tx) => createQuestion(tx, alice, QUESTION));
    const { id: kid } = await withUser(alice, (tx) => createKnowledge(tx, alice, KNOWLEDGE));

    // Read
    expect(await withUser(bob, (tx) => getQuestion(tx, qid))).toBeNull();
    expect((await withUser(bob, (tx) => listQuestions(tx, parseQuestionFilters({})))).total).toBe(0);
    expect((await withUser(alice, (tx) => listQuestions(tx, parseQuestionFilters({})))).total).toBe(1);

    // Modify
    await expect(withUser(bob, (tx) => updateQuestion(tx, bob, qid, 1, { ...QUESTION, prompt: "hijack" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(withUser(bob, (tx) => setArchived(tx, qid, true))).rejects.toMatchObject({ code: "NOT_FOUND" });
    // A query that forgets the owner filter still cannot touch another user's rows:
    // PostgreSQL RLS hides them, SQLite's write guards abort the statement.
    const raw = await withUser(bob, (tx) => tx`UPDATE questions SET prompt = 'x' WHERE id = ${qid}`).catch((e) => e);
    if (dialect() === "postgres") expect(raw.count).toBe(0);
    else expect(dbErrorKind(raw)).toBe("forbidden");

    // Insert rows claiming another owner
    const forged = await withUser(bob, (tx) => tx`INSERT INTO topics (owner_id, name) VALUES (${alice}, 'forged')`).catch((e) => e);
    expect(dbErrorKind(forged)).toBe("forbidden");

    // Cross-user links are rejected by the composite foreign keys
    const { id: bobQ } = await withUser(bob, (tx) => createQuestion(tx, bob, QUESTION));
    const link = await withUser(bob, (tx) =>
      tx`INSERT INTO question_knowledge (owner_id, question_id, knowledge_id) VALUES (${bob}, ${bobQ}, ${kid})`,
    ).catch((e) => e);
    expect(dbErrorKind(link)).toBe("foreign_key");
    const viaService = await withUser(bob, (tx) => createQuestion(tx, bob, { ...QUESTION, knowledgeIds: [kid] })).catch((e) => e);
    expect(dbErrorKind(viaService)).toBe("foreign_key");
    // …and so is a question filed under another user's topic.
    const [aliceTopic] = await withUser(alice, (tx) => tx<{ id: string }[]>`SELECT id FROM topics WHERE ${tx.owner()}`);
    const crossTopic = await withUser(bob, (tx) =>
      tx`INSERT INTO questions (owner_id, topic_id, prompt, answer_md) VALUES (${bob}, ${aliceTopic.id}, 'p', 'a')`,
    ).catch((e) => e);
    expect(dbErrorKind(crossTopic)).toBe("foreign_key");

    // Export only contains the caller's data
    const backup = JSON.parse(await exportBackup(bob));
    expect(backup.questions).toHaveLength(1);
    expect(backup.questions[0].id).toBe(bobQ);
    expect(backup.knowledge_items).toHaveLength(0);

    const still = await withUser(alice, (tx) => getQuestion(tx, qid));
    expect(still?.prompt).toBe(QUESTION.prompt);
  });

  it("the application connection cannot read or write user data without a user context", async () => {
    const alice = await createUser("alice");
    await withUser(alice, (tx) => createQuestion(tx, alice, QUESTION));
    const write = await system()`UPDATE questions SET prompt = 'x'`.then(
      (r) => r.count,
      (e) => dbErrorKind(e),
    );
    if (dialect() === "postgres") {
      expect(write).toBe(0);
      const rows = await system()`SELECT count(*) AS n FROM questions`;
      expect(rows[0].n).toBe(0);
      const [role] = await system()`SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`;
      expect(role).toEqual({ rolbypassrls: false, rolsuper: false });
    } else {
      expect(write).toBe("forbidden");
    }
  });
});

describe("version-conditioned edits", () => {
  it("rejects a stale version and returns the server copy", async () => {
    const alice = await createUser();
    const { id } = await withUser(alice, (tx) => createQuestion(tx, alice, QUESTION));
    const first = await withUser(alice, (tx) => updateQuestion(tx, alice, id, 1, { ...QUESTION, answerMd: "第二版" }));
    expect(first).toEqual({ version: 2, answerChanged: true });
    const err = await withUser(alice, (tx) => updateQuestion(tx, alice, id, 1, { ...QUESTION, answerMd: "旧设备" })).catch((e) => e);
    expect(err.code).toBe("CONFLICT");
    expect(err.extra.server.answerMd).toBe("第二版");
    expect((await withUser(alice, (tx) => getQuestion(tx, id)))?.answerMd).toBe("第二版");
  });
});
