import type { PickerItem } from "@/components/forms/link-picker";
import type { KnowledgeDetail } from "./service";

/** Form values shared by server pages (initial data) and the client form. */
export type KnowledgeFormValues = {
  title: string;
  summary: string;
  bodyMd: string;
  topic: string;
  tags: string[];
  sourceUrl: string;
  sourceNote: string;
  questions: PickerItem[];
};

export const EMPTY_KNOWLEDGE: KnowledgeFormValues = {
  title: "",
  summary: "",
  bodyMd: "",
  topic: "",
  tags: [],
  sourceUrl: "",
  sourceNote: "",
  questions: [],
};

export function knowledgeToFormValues(k: KnowledgeDetail): KnowledgeFormValues {
  return {
    title: k.title,
    summary: k.summary,
    bodyMd: k.bodyMd,
    topic: k.topicName ?? "",
    tags: k.tags.map((t) => t.name),
    sourceUrl: k.sourceUrl ?? "",
    sourceNote: k.sourceNote ?? "",
    questions: k.questions.map((q) => ({ id: q.id, label: q.prompt })),
  };
}
