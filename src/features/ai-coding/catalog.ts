import { readFile } from "node:fs/promises";
import { catalogSchema } from "../../../services/judge/contracts";
import { taskHash } from "../../../services/judge/task-hash";
import { CodingFailure } from "./schemas";
import type { CodingStyle } from "@/lib/coding-task";
import type { Tx } from "@/lib/db/core";
import { ActionFailure } from "@/lib/action-failure";
import { evaluationTask } from "@/features/questions/coding-judge";

export async function taskManifest(questionId: string, language: string, tx?: Tx): Promise<{ taskHash: string; cases: number; style?: CodingStyle }> {
  if (tx) {
    const own = await evaluationTask(tx, questionId).catch((e: unknown) => {
      throw e instanceof ActionFailure ? new CodingFailure(422, e.message) : e;
    });
    if (own) return { taskHash: own.taskHash, cases: own.cases.length, style: own.style };
  }
  const path = process.env.AI_CODING_CATALOG_PATH;
  if (!path) throw new CodingFailure(503, "这道题还没有测试用例：先在编辑页添加样例或隐藏用例，再来评测");
  try {
    const bytes = await readFile(path);
    if (bytes.length > 10_000_000) throw new Error("Catalog too large");
    const catalog = catalogSchema.parse(JSON.parse(bytes.toString("utf8")));
    if (!Object.hasOwn(catalog, questionId) || !Object.hasOwn(catalog[questionId].languages, language)) throw new CodingFailure(422, "此题尚未配置对应语言的测试用例");
    return { taskHash: taskHash(catalog[questionId]), cases: catalog[questionId].cases.length };
  } catch (e) {
    if (e instanceof CodingFailure) throw e;
    throw new CodingFailure(503, "私有测试目录无法读取或校验失败");
  }
}
