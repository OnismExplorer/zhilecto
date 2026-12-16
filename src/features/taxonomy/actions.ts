"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { labelColorSchema, TAXONOMY_DESCRIPTION_MAX } from "@/lib/taxonomy";
import { tagName, topicName } from "@/lib/validation/schemas";
import { bulkTaxonomy, createTaxonomy, deleteTag, deleteTopic, deleteUnusedTaxonomy, mergeTag, mergeTopic, updateTaxonomy } from "./service";

const id = z.uuid();
const kind = z.enum(["topic", "tag"]);
const settings = (k: "topic" | "tag") =>
  z.object({
    name: (k === "topic" ? topicName : tagName).refine((v) => v.length > 0, k === "topic" ? "专题名称不能为空" : "标签名称不能为空"),
    color: labelColorSchema.nullable().default(null),
    description: z.string().trim().max(TAXONOMY_DESCRIPTION_MAX, `说明最多 ${TAXONOMY_DESCRIPTION_MAX} 字`).default(""),
    // Topics only; left out it keeps the current parent.
    parentId: k === "topic" ? id.nullable().optional() : z.undefined().optional(),
  });

export async function createTaxonomyAction(k: "topic" | "tag", input: unknown) {
  return authed(async (user) => {
    const which = kind.parse(k);
    const data = settings(which).parse(input);
    const created = await withUser(user.id, (tx) => createTaxonomy(tx, user.id, which, data));
    revalidatePath("/", "layout");
    return created;
  });
}

export async function updateTaxonomyAction(k: "topic" | "tag", itemId: string, input: unknown) {
  return authed(async (user) => {
    const which = kind.parse(k);
    const data = settings(which).parse(input);
    await withUser(user.id, (tx) => updateTaxonomy(tx, which, id.parse(itemId), data));
    revalidatePath("/", "layout");
  });
}

export async function deleteTaxonomyAction(k: "topic" | "tag", itemId: string) {
  return authed(async (user) => {
    const which = kind.parse(k);
    await withUser(user.id, (tx) => (which === "topic" ? deleteTopic(tx, id.parse(itemId)) : deleteTag(tx, id.parse(itemId))));
    revalidatePath("/", "layout");
  });
}

export async function mergeTaxonomyAction(k: "topic" | "tag", sourceId: string, targetId: string) {
  return authed(async (user) => {
    const [s, t] = [id.parse(sourceId), id.parse(targetId)];
    await withUser(user.id, (tx) => (kind.parse(k) === "topic" ? mergeTopic(tx, user.id, s, t) : mergeTag(tx, user.id, s, t)));
    revalidatePath("/", "layout");
  });
}

const bulkOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("delete") }),
  z.object({ op: z.literal("color"), color: labelColorSchema.nullable() }),
  z.object({ op: z.literal("merge"), targetId: id }),
  z.object({ op: z.literal("parent"), parentId: id.nullable() }),
]);

/** Delete, recolour, merge or (topics) move several at once. */
export async function bulkTaxonomyAction(k: "topic" | "tag", ids: unknown, change: unknown) {
  return authed(async (user) => {
    const which = kind.parse(k);
    const list = z.array(id).min(1, "请先选择").max(200).parse(ids);
    const n = await withUser(user.id, (tx) => bulkTaxonomy(tx, user.id, which, list, bulkOp.parse(change)));
    revalidatePath("/", "layout");
    return { count: n };
  });
}

/** Removes the topics or tags nothing refers to. */
export async function deleteUnusedTaxonomyAction(k: "topic" | "tag") {
  return authed(async (user) => {
    const names = await withUser(user.id, (tx) => deleteUnusedTaxonomy(tx, kind.parse(k)));
    revalidatePath("/", "layout");
    return { names };
  });
}
