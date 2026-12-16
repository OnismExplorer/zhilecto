"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { LIMITS } from "@/lib/validation/limits";
import { findKnowledgeByTitle } from "@/features/knowledge/service";
import { duplicateDecision } from "./csv";
import { commitQuestions, previewQuestions } from "./import-service";

const fileName = z.string().max(255).nullable();
const source = z.discriminatedUnion("format", [
  z.object({ format: z.literal("csv"), text: z.string().max(LIMITS.csvMaxBytes + 1024, "文件超过 5 MB，请拆分后导入。") }),
  z.object({ format: z.enum(["xlsx", "apkg"]), data: z.base64().max(Math.ceil((LIMITS.xlsxMaxBytes * 4) / 3) + 16, "文件超过 10 MB，请拆分后导入。") }),
]);

/** Validates a question file (CSV or Excel) and reports duplicates. Writes nothing. */
export async function previewQuestionImportAction(input: unknown) {
  return authed(async (user) => withUser(user.id, (tx) => previewQuestions(tx, source.parse(input))), { readOnly: true });
}

const commitInput = z.object({
  requestId: z.uuid(),
  source,
  fileName,
  decisions: z.record(z.string(), duplicateDecision),
  defaultDecision: duplicateDecision.default("skip"),
});

/** Imports the whole file in one transaction; retrying the same requestId returns the first result. */
export async function commitQuestionImportAction(input: unknown) {
  return authed(async (user) => {
    const data = commitInput.parse(input);
    const res = await withUser(user.id, (tx) => commitQuestions(tx, user.id, data));
    revalidatePath("/", "layout");
    return res;
  });
}

export async function checkKnowledgeTitleAction(title: string) {
  return authed(async (user) => withUser(user.id, (tx) => findKnowledgeByTitle(tx, z.string().max(LIMITS.titleMax).parse(title))), { readOnly: true });
}
