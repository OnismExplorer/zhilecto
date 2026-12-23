/** 回收站: how long deleted questions and knowledge items can be put back (shared with client components). */
export const TRASH_DAYS = 30;

export type TrashKind = "question" | "knowledge";
export const TRASH_KINDS = ["question", "knowledge"] as const;

export const TRASH_NOUN: Record<TrashKind, { one: string; unit: string; name: string }> = {
  question: { one: "这道题", unit: "道题", name: "题目" },
  knowledge: { one: "这条知识点", unit: "条知识点", name: "知识点" },
};

/** Whole days left before an item goes for good (at least 1 until the scheduler takes it). */
export const trashDaysLeft = (deletedAt: Date | string, now: Date) =>
  Math.max(1, Math.ceil((new Date(deletedAt).getTime() + TRASH_DAYS * 86400_000 - now.getTime()) / 86400_000));
