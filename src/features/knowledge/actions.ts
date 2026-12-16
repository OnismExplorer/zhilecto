"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { knowledgeInput } from "@/lib/validation/schemas";
import {
  createKnowledge,
  getKnowledge,
  searchKnowledgeForPicker,
  setKnowledgeArchived,
  setKnowledgeStarred,
  updateKnowledge,
  markKnowledgeViewed,
} from "./service";
import { queueKnowledgeCard, rateKnowledgeCard } from "./review-service";

const id = z.uuid();

export async function createKnowledgeAction(input: unknown) {
  return authed(async (user) => {
    const data = knowledgeInput.parse(input);
    const row = await withUser(user.id, (tx) => createKnowledge(tx, user.id, data));
    revalidatePath("/", "layout");
    return row;
  });
}

export async function updateKnowledgeAction(knowledgeId: string, expectedVersion: number, input: unknown) {
  return authed(async (user) => {
    const data = knowledgeInput.parse(input);
    const res = await withUser(user.id, (tx) =>
      updateKnowledge(tx, user.id, id.parse(knowledgeId), z.number().int().parse(expectedVersion), data),
    );
    revalidatePath("/", "layout");
    return res;
  });
}

export async function setKnowledgeArchivedAction(knowledgeId: string, archived: boolean) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setKnowledgeArchived(tx, id.parse(knowledgeId), archived));
    revalidatePath("/", "layout");
  });
}

export async function searchKnowledgeAction(query: string) {
  return authed(async (user) =>
    withUser(user.id, (tx) => searchKnowledgeForPicker(tx, z.string().max(100).parse(query))),
    { readOnly: true },
  );
}

/** Loads a knowledge item for the in-practice drawer (no navigation, no review record). */
export async function getKnowledgeForDrawerAction(knowledgeId: string) {
  return authed(async (user) => {
    const k = await withUser(user.id, (tx) => getKnowledge(tx, id.parse(knowledgeId)));
    if (!k) throw new ActionFailure("NOT_FOUND", "知识点不存在。");
    return { id: k.id, title: k.title, summary: k.summary, bodyMd: k.bodyMd, topicName: k.topicName };
  }, { readOnly: true });
}

export async function setKnowledgeStarredAction(knowledgeId: string, starred: boolean) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => setKnowledgeStarred(tx, id.parse(knowledgeId), z.boolean().parse(starred)));
    revalidatePath("/knowledge");
  });
}

const cardRating = z.object({
  knowledgeId: z.uuid(),
  rating: z.enum(["again", "hard", "good"]),
  requestId: z.uuid(),
  expectedStateVersion: z.number().int().min(0),
});

export async function rateKnowledgeCardAction(input: unknown) {
  return authed(async (user) => {
    const data = cardRating.parse(input);
    const res = await withUser(user.id, (tx) => rateKnowledgeCard(tx, user.id, data));
    revalidatePath("/today");
    return res;
  });
}

export async function markKnowledgeReadAction(knowledgeId: string, queueForReview = false) {
  return authed(async (user) => {
    const kid = id.parse(knowledgeId);
    await withUser(user.id, async (tx) => {
      await markKnowledgeViewed(tx, kid);
      if (queueForReview) await queueKnowledgeCard(tx, user.id, kid);
    });
  });
}
