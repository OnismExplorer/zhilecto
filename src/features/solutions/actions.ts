"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authed } from "@/lib/action";
import { withAdmin } from "@/lib/db";
import {
  addTerms,
  decideSolution,
  deleteSolution,
  giveUpForSolutions,
  removeTerm,
  REPORT_REASONS,
  reportSolution,
  setCommunity,
  submitSolution,
  termsInput,
  voteSolution,
} from "./service";

const id = z.uuid();
const refresh = (questionId?: string) => {
  if (questionId) revalidatePath(`/questions/${questionId}`);
};

export async function submitSolutionAction(questionId: string, input: unknown) {
  return authed(async (user) => {
    const r = await submitSolution(user.id, id.parse(questionId), input);
    refresh(questionId);
    return r;
  });
}

export async function deleteSolutionAction(questionId: string, postId: string) {
  return authed(async (user) => {
    await deleteSolution(user.id, id.parse(postId));
    refresh(questionId);
  });
}

export async function giveUpForSolutionsAction(questionId: string) {
  return authed(async (user) => {
    await giveUpForSolutions(user.id, id.parse(questionId));
    refresh(questionId);
  });
}

export async function voteSolutionAction(questionId: string, postId: string, kind: "clear" | "clever", on: boolean) {
  return authed(async (user) => {
    await voteSolution(user.id, id.parse(postId), z.enum(["clear", "clever"]).parse(kind), z.boolean().parse(on));
    refresh(questionId);
  });
}

export async function reportSolutionAction(questionId: string, postId: string, reason: string) {
  return authed(async (user) => {
    const r = await reportSolution(user.id, id.parse(postId), z.enum(REPORT_REASONS).parse(reason));
    refresh(questionId);
    return r;
  });
}

// The console.
const consoleDone = () => revalidatePath("/admin/community");

export async function decideSolutionAction(postId: string, decision: "publish" | "reject", note = "") {
  return authed(async (user) => {
    await withAdmin((tx) => decideSolution(tx, user.id, id.parse(postId), z.enum(["publish", "reject"]).parse(decision), z.string().max(200).parse(note)));
    consoleDone();
  });
}

export async function addTermsAction(input: unknown) {
  return authed(async (user) => {
    const n = await withAdmin((tx) => addTerms(tx, user.id, termsInput.parse(input)));
    consoleDone();
    return { added: n };
  });
}

export async function removeTermAction(term: string) {
  return authed(async (user) => {
    await withAdmin((tx) => removeTerm(tx, user.id, z.string().min(1).max(50).parse(term)));
    consoleDone();
  });
}

export async function setCommunityAction(input: unknown) {
  return authed(async (user) => {
    const v = z.object({ enabled: z.boolean(), linkAllow: z.string().max(2000) }).parse(input);
    await withAdmin((tx) => setCommunity(tx, user.id, v));
    consoleDone();
  });
}
