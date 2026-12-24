"use client";

import { clsx } from "clsx";
import { Square, Volume2 } from "lucide-react";
import { useEffect, useId, useSyncExternalStore } from "react";
import { utterances, type Utterance } from "@/lib/speech";
import { idleState, onSpeech, speechState, speechSupported, startSpeech, stopSpeech } from "./player";

const never = () => () => {};
/** False on the server and where the browser cannot read aloud (then nothing is offered). */
export const useSpeechSupported = () => useSyncExternalStore(never, speechSupported, () => false);
export const useSpeechState = () => useSyncExternalStore(onSpeech, speechState, idleState);

/** Reads a text aloud, and stops on a second press or when the text leaves the page. */
export function SpeakButton({ text, label, short = "朗读", className }: { /** Markdown, or what it was turned into. */ text: string | (() => Utterance[]); /** What is read, for screen readers: "朗读题目". */ label: string; short?: string; className?: string }) {
  const id = useId();
  const supported = useSpeechSupported();
  const state = useSpeechState();
  const mine = state.id === id;
  const playing = mine && state.status === "playing";
  useEffect(() => () => stopSpeech(id), [id]);
  if (!supported) return null;
  return (
    <span className={clsx("inline-flex flex-wrap items-center gap-2", className)}>
      <button
        type="button"
        aria-pressed={playing}
        aria-label={playing ? "停止朗读" : label}
        onClick={() => (playing ? stopSpeech(id) : startSpeech(id, typeof text === "function" ? text() : utterances(text)))}
        className={clsx("zl-press inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium", playing ? "bg-pine-soft text-pine" : "text-ink-3 hover:bg-paper-2 hover:text-ink")}
      >
        {playing ? <Square className="size-3.5 fill-current" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
        {playing ? "停止" : short}
      </button>
      {mine && state.error && (
        <span role="alert" className="text-xs text-again">
          {state.error}
        </span>
      )}
    </span>
  );
}
