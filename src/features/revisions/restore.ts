import "server-only";
import { z } from "zod";
import { ActionFailure } from "@/lib/action";
import type { Tx } from "@/lib/db";
import { knowledgeInput, questionInput } from "@/lib/validation/schemas";
import { getQuestion, updateQuestion } from "@/features/questions/service";
import { getKnowledge, updateKnowledge } from "@/features/knowledge/service";
import { listRevisions, topicForRestore, type KnowledgeSnapshot, type QuestionSnapshot } from "./service";

/**
 * Puts an earlier version's content back. Links to other items (knowledge ↔ questions), the
 * external id and a coding question's hidden tests stay as they are now. It is an ordinary,
 * version-checked edit, so the version it replaces is kept in the history first.
 */
function invalid(err: unknown): never {
  if (err instanceof z.ZodError) {
    throw new ActionFailure("VALIDATION", `这个版本无法直接恢复：${err.issues[0]?.message ?? "内容不完整"}。可以打开编辑页手动修改。`);
  }
  throw err;
}

async function revision<S>(revs: { id: string; snapshot: S }[], revisionId: string) {
  const rev = revs.find((r) => r.id === revisionId);
  if (!rev) throw new ActionFailure("NOT_FOUND", "这个历史版本不存在或已被清理。");
  return rev.snapshot;
}

export async function restoreQuestionRevision(tx: Tx, ownerId: string, questionId: string, revisionId: string, expectedVersion: number) {
  const current = await getQuestion(tx, questionId);
  if (!current) throw new ActionFailure("NOT_FOUND", "题目不存在或已被删除。");
  const s: QuestionSnapshot = await revision(await listRevisions(tx, "question", questionId), revisionId);
  let data;
  try {
    data = questionInput.parse({
      title: s.title,
      type: s.type,
      prompt: s.prompt,
      options: s.options,
      answerKey: s.answerKey,
      keyPointsMd: s.keyPointsMd,
      answerMd: s.answerMd,
      personalAnswerMd: s.personalAnswerMd,
      pitfallsMd: s.pitfallsMd,
      difficulty: s.difficulty,
      sourceUrl: s.sourceUrl ?? "",
      sourceNote: s.sourceNote ?? "",
      topic: await topicForRestore(tx, s),
      tags: s.tags,
      externalId: current.externalId ?? "",
      knowledgeIds: current.knowledge.map((k) => k.id),
      // No `judgeCases`: history does not keep them, and the update leaves them as they are.
    });
  } catch (err) {
    invalid(err);
  }
  return updateQuestion(tx, ownerId, questionId, expectedVersion, data, { keepRevision: true });
}

export async function restoreKnowledgeRevision(tx: Tx, ownerId: string, knowledgeId: string, revisionId: string, expectedVersion: number) {
  const current = await getKnowledge(tx, knowledgeId);
  if (!current) throw new ActionFailure("NOT_FOUND", "知识点不存在或已被删除。");
  const s: KnowledgeSnapshot = await revision(await listRevisions(tx, "knowledge", knowledgeId), revisionId);
  let data;
  try {
    data = knowledgeInput.parse({
      title: s.title,
      summary: s.summary,
      bodyMd: s.bodyMd,
      sourceUrl: s.sourceUrl ?? "",
      sourceNote: s.sourceNote ?? "",
      topic: await topicForRestore(tx, s),
      tags: s.tags,
      questionIds: current.questions.map((q) => q.id),
    });
  } catch (err) {
    invalid(err);
  }
  return updateKnowledge(tx, ownerId, knowledgeId, expectedVersion, data, { keepRevision: true });
}
