import { z } from "zod";
import { QUESTION_TYPES } from "@/lib/question-types";

/** Free practice: at most this many questions per session. */
export const PRACTICE_MAX = 50;
/** Saved free-practice setups per account. */
export const PRESETS_MAX = 12;
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;

/**
 * What free practice draws from (shared by the start panel, the server and saved presets). Empty
 * or missing filters do not narrow the pool; a topic includes its subtopics.
 */
export const practiceConfig = z.object({
  types: z.array(z.enum(QUESTION_TYPES)).min(1, "至少选择一种题型").max(QUESTION_TYPES.length).optional(),
  /** Any of these topics (each with its subtopics). */
  topicIds: z.array(z.uuid()).max(100).optional(),
  /** Any of these tags. */
  tagIds: z.array(z.uuid()).max(100).optional(),
  difficulty: z.array(z.enum(DIFFICULTIES)).max(3).optional(),
  starred: z.boolean().optional(),
  wrong: z.boolean().optional(),
  count: z.number().int().min(1, "至少 1 道").max(PRACTICE_MAX, `一次最多 ${PRACTICE_MAX} 道`),
  order: z.enum(["weak", "random"]).default("weak"),
  /** 背题模式: answers are shown at once and the learner only rates how well they knew each one. */
  recite: z.boolean().optional(),
});
export type PracticeConfig = z.output<typeof practiceConfig>;
export type PracticeFilters = Omit<PracticeConfig, "count" | "order" | "recite">;

/** Presets saved before topics and tags took several values had a single topicId / tagId. */
function legacyConfig(c: unknown) {
  if (!c || typeof c !== "object") return c;
  const { topicId, tagId, ...rest } = c as Record<string, unknown>;
  return { ...rest, ...(typeof topicId === "string" && !("topicIds" in rest) ? { topicIds: [topicId] } : {}), ...(typeof tagId === "string" && !("tagIds" in rest) ? { tagIds: [tagId] } : {}) };
}

export const presetName = z.string().trim().min(1, "请填写名称").max(30, "名称最多 30 字");
export type PracticePreset = { id: string; name: string; config: PracticeConfig };
/** Stored presets, read leniently: anything no longer valid is dropped. */
export const storedPresets = z
  .array(z.unknown())
  .catch([])
  .transform((list) =>
    list.flatMap((p): PracticePreset[] => {
      const r = z.object({ id: z.uuid(), name: presetName, config: z.preprocess(legacyConfig, practiceConfig) }).safeParse(p);
      return r.success ? [r.data] : [];
    }),
  );
