"use client";

import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";
import { answerSpeech, questionSpeech, SHOWN_ORDER } from "@/lib/speech";
import { SpeakButton } from "./speak-button";

type Q = { type: QuestionType; title?: string | null; prompt: string; options: ChoiceOption[] | null; answerKey: AnswerKey | null; keyPointsMd: string; answerMd: string };

/** Reads a question, or its whole answer, on pages rendered by the server. */
export function SpeakQuestion({ q, part, className }: { q: Q; part: "question" | "answer"; className?: string }) {
  return part === "question" ? (
    <SpeakButton text={() => questionSpeech(q, SHOWN_ORDER)} label="朗读题目" className={className} />
  ) : (
    <SpeakButton text={() => answerSpeech(q, true)} label="朗读答案" short="朗读答案" className={className} />
  );
}
