import { LIMITS } from "@/lib/validation/limits";
import { z } from "zod";
import { QUESTION_TYPES, type QuestionType } from "@/lib/question-types";

const MASTERY = ["new", "due", "again", "hard", "good"] as const;

/** A comma-separated list in the URL ("a,b"); unknown entries are dropped, none at all means no filter. */
const csv = <T extends string>(item: z.ZodType<T>) =>
  z
    .string()
    .transform((v, ctx) => {
      const list = [...new Set(v.split(","))].filter((x): x is T => item.safeParse(x).success);
      if (!list.length || list.length > 100) {
        ctx.addIssue({ code: "custom", message: "no usable values" });
        return z.NEVER;
      }
      return list;
    })
    .optional()
    .catch(undefined);

/** Question list filters, mirrored in the URL so refresh/back keep them. Topics, tags and mastery take several values (any of them matches). */
const schema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  /** Topics (each with its subtopics) and/or "none" for 未分类. */
  topic: csv(z.union([z.uuid(), z.literal("none")])),
  tag: csv(z.uuid()),
  mastery: csv(z.enum(MASTERY)),
  status: z.enum(["active", "archived"]).default("active").catch("active"),
  starred: z.literal("1").optional().catch(undefined),
  /** Limit to the topics of a study plan. */
  plan: z.uuid().optional().catch(undefined),
  /** Comma-separated question types, e.g. "single,multiple". */
  types: z
    .string()
    .transform((v) => v.split(",").filter((t): t is QuestionType => (QUESTION_TYPES as readonly string[]).includes(t)))
    .pipe(z.array(z.enum(QUESTION_TYPES)).min(1))
    .optional()
    .catch(undefined),
  /** Only questions in the wrong-answer book (unresolved). */
  wrong: z.literal("1").optional().catch(undefined),
  /** Only questions linked to this knowledge item. */
  knowledge: z.uuid().optional().catch(undefined),
  /** Defaults to relevance while searching, otherwise to most recently updated. */
  sort: z.enum(["relevance", "updated", "due", "created"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
  size: z.coerce.number().int().refine((n) => LIMITS.pageSizes.includes(n)).default(LIMITS.pageSize).catch(LIMITS.pageSize),
});

export type QuestionFilters = Omit<z.output<typeof schema>, "sort"> & { sort: "relevance" | "updated" | "due" | "created" };

export function parseQuestionFilters(params: Record<string, string | string[] | undefined>): QuestionFilters {
  const flat = Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v === "" ? undefined : v]),
  );
  const f = schema.parse(flat);
  const sort = f.sort === "relevance" && !f.q ? "updated" : (f.sort ?? (f.q ? "relevance" : "updated"));
  return { ...f, sort };
}

export function questionFilterQuery(f: Partial<QuestionFilters>): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.topic?.length) p.set("topic", f.topic.join(","));
  if (f.tag?.length) p.set("tag", f.tag.join(","));
  if (f.mastery?.length) p.set("mastery", f.mastery.join(","));
  if (f.status && f.status !== "active") p.set("status", f.status);
  if (f.starred) p.set("starred", "1");
  if (f.plan) p.set("plan", f.plan);
  if (f.types?.length) p.set("types", f.types.join(","));
  if (f.wrong) p.set("wrong", "1");
  if (f.knowledge) p.set("knowledge", f.knowledge);
  if (f.sort && f.sort !== (f.q ? "relevance" : "updated")) p.set("sort", f.sort);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  if (f.size && f.size !== LIMITS.pageSize) p.set("size", String(f.size));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const MASTERY_LABEL: Record<(typeof MASTERY)[number], string> = {
  new: "新题",
  due: "已到期",
  again: "最近：不会",
  hard: "最近：模糊",
  good: "最近：熟悉",
};
