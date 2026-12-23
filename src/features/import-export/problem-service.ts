import "server-only";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { LIMITS } from "@/lib/validation/limits";
import { questionInput, type QuestionData } from "@/lib/validation/schemas";
import { attachmentUrl } from "@/features/attachments/media";
import { saveAttachment } from "@/features/attachments/service";
import { createQuestion, getEditableQuestion, updateQuestion } from "@/features/questions/service";
import { duplicateDecision } from "./csv";
import { claimImportJob, digest, finishImportJob } from "./import-service";
import { rewriteLocalImages } from "./markdown-batch";

export type ProblemDuplicate = { id: string; title: string; by: "external_id" | "title" };

/** Questions the account has already: the same problem of the same judge, or a coding question of that title. */
export async function findProblemDuplicates(tx: Tx, list: { externalId: string | null; title: string }[]): Promise<(ProblemDuplicate | null)[]> {
  const external = list.flatMap((p) => (p.externalId ? [p.externalId] : []));
  const titles = list.map((p) => p.title).filter(Boolean);
  const byExternal = external.length
    ? await tx<{ id: string; title: string; externalId: string }[]>`SELECT id, title, external_id FROM questions WHERE ${tx.owner()} AND deleted_at IS NULL AND external_id IN ${tx.in(external)}`
    : [];
  const byTitle = titles.length
    ? await tx<{ id: string; title: string }[]>`SELECT id, title FROM questions WHERE ${tx.owner()} AND deleted_at IS NULL AND type = 'coding' AND title IN ${tx.in(titles)} ORDER BY created_at, id`
    : [];
  return list.map((p) => {
    const same = byExternal.find((q) => q.externalId === p.externalId);
    if (same) return { id: same.id, title: same.title, by: "external_id" };
    const named = byTitle.find((q) => q.title === p.title);
    return named ? { id: named.id, title: named.title, by: "title" } : null;
  });
}

export const problemImportInput = z.object({
  requestId: z.uuid(),
  fileName: z.string().max(255).nullable(),
  /** What to do when the question is there already. */
  decision: duplicateDecision,
  question: z.record(z.string(), z.unknown()),
  images: z
    .array(z.object({ target: z.string().max(500), name: z.string().max(255), data: z.base64().max(Math.ceil((LIMITS.imageMaxBytes * 4) / 3) + 16) }))
    .max(50),
});
export type ProblemImportResult = { id: string; outcome: "created" | "overwritten" | "skipped"; images: number; unreadableImages: number };

/** Imports one problem of a package in the caller's transaction; the same request id returns the first result. */
export async function importProblem(tx: Tx, ownerId: string, input: z.output<typeof problemImportInput>): Promise<ProblemImportResult & { replayed: boolean }> {
  const { requestId, decision, images } = input;
  const prior = await claimImportJob(tx, ownerId, requestId, "questions_xlsx", input.fileName, digest(JSON.stringify([input.question, images])));
  if (prior) return { ...(prior as ProblemImportResult), replayed: true };

  const draft = questionInput.parse(input.question);
  if (draft.type !== "coding") throw new ActionFailure("VALIDATION", "只能导入编程题。");
  const [duplicate] = await findProblemDuplicates(tx, [{ externalId: draft.externalId, title: draft.title ?? "" }]);
  const done = async (r: ProblemImportResult) => {
    await finishImportJob(tx, requestId, r);
    return { ...r, replayed: false };
  };
  if (duplicate && decision === "skip") return done({ id: duplicate.id, outcome: "skipped", images: 0, unreadableImages: 0 });

  const urls = new Map<string, string>();
  let unreadableImages = 0;
  for (const image of images) {
    try {
      urls.set(image.target, attachmentUrl((await saveAttachment(tx, ownerId, new Uint8Array(Buffer.from(image.data, "base64")), image.name)).id));
    } catch (e) {
      // An image of another format does not stop the problem; a full account does.
      if (!(e instanceof ActionFailure) || !e.message.startsWith("只支持")) throw e;
      unreadableImages++;
    }
  }
  // Longer after its images have addresses: checked again.
  const data: QuestionData = questionInput.parse({ ...input.question, prompt: rewriteLocalImages(draft.prompt, urls), answerMd: rewriteLocalImages(draft.answerMd, urls) });

  if (duplicate && decision === "overwrite") {
    const current = (await getEditableQuestion(tx, duplicate.id))!;
    // The problem is replaced; what the learner wrote and arranged stays (and the old text is in the history).
    await updateQuestion(tx, ownerId, duplicate.id, current.version, {
      ...data,
      personalAnswerMd: current.personalAnswerMd,
      pitfallsMd: current.pitfallsMd,
      keyPointsMd: data.keyPointsMd || current.keyPointsMd,
      topic: data.topic || (current.topicName ?? ""),
      tags: [...new Map([...data.tags, ...current.tags.map((t) => t.name)].map((t) => [t.toLowerCase(), t])).values()].slice(0, LIMITS.tagsPerItem),
      knowledgeIds: current.knowledge.map((k) => k.id),
      externalId: data.externalId ?? current.externalId,
    }, { keepRevision: true });
    return done({ id: duplicate.id, outcome: "overwritten", images: urls.size, unreadableImages });
  }
  const { id } = await createQuestion(tx, ownerId, duplicate?.by === "external_id" ? { ...data, externalId: null } : data);
  return done({ id, outcome: "created", images: urls.size, unreadableImages });
}
