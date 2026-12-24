"use client";

import { Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { readSpeechPrefs, saveSpeechPrefs, SPEECH_RATES, startSpeech, stopSpeech, type SpeechPrefs } from "@/components/speech/player";
import { useSpeechState, useSpeechSupported } from "@/components/speech/speak-button";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { utterances } from "@/lib/speech";

const TRY_ID = "speech-try";
const SAMPLE = utterances("这是知拾的朗读声音。\nReading aloud in English sounds like this.");

/** Speed and voices for reading aloud, on this device (each device has voices of its own). */
export function SpeechSettings() {
  const supported = useSpeechSupported();
  const state = useSpeechState();
  const [prefs, setPrefs] = useState<SpeechPrefs>({ rate: 1, zh: "", en: "" });
  const [voices, setVoices] = useState<{ uri: string; name: string; lang: string }[]>([]);
  useEffect(() => {
    if (!supported) return;
    // The list may arrive a moment later.
    const read = () => {
      setPrefs(readSpeechPrefs());
      setVoices(speechSynthesis.getVoices().map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang.replace("_", "-") })));
    };
    const t = setTimeout(read, 0);
    speechSynthesis.addEventListener?.("voiceschanged", read);
    return () => {
      clearTimeout(t);
      speechSynthesis.removeEventListener?.("voiceschanged", read);
      stopSpeech(TRY_ID);
    };
  }, [supported]);
  if (!supported) return <p className="text-sm text-ink-3">这个浏览器不支持朗读，请换用 Safari、Chrome 或 Edge。</p>;
  const save = (next: Partial<SpeechPrefs>) => {
    const p = { ...prefs, ...next };
    setPrefs(p);
    saveSpeechPrefs(p);
  };
  const playing = state.id === TRY_ID && state.status === "playing";
  const pick = (key: "zh" | "en", label: string) => {
    const list = voices.filter((v) => v.lang.toLowerCase().startsWith(key));
    return (
      <Field label={label} htmlFor={`speech-${key}`} hint={list.length ? undefined : "这台设备没有列出可选的声音"}>
        <Select id={`speech-${key}`} value={list.some((v) => v.uri === prefs[key]) ? prefs[key] : ""} onChange={(e) => save({ [key]: e.target.value })}>
          <option value="">系统默认</option>
          {list.map((v) => (
            <option key={v.uri} value={v.uri}>
              {v.name}（{v.lang}）
            </option>
          ))}
        </Select>
      </Field>
    );
  };
  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-sm font-medium">语速</p>
        <Segmented aria-label="朗读语速" value={String(prefs.rate)} onChange={(v) => save({ rate: Number(v) })} options={SPEECH_RATES.map((n) => ({ value: String(n), label: `${n}×` }))} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {pick("zh", "中文声音")}
        {pick("en", "英文声音")}
      </div>
      <Button variant="secondary" onClick={() => (playing ? stopSpeech(TRY_ID) : startSpeech(TRY_ID, SAMPLE))}>
        {playing ? <Square className="size-4 fill-current" aria-hidden="true" /> : <Play className="size-4 fill-current" aria-hidden="true" />}
        {playing ? "停止" : "试听"}
      </Button>
      {state.id === TRY_ID && state.error && (
        <p role="alert" className="text-sm text-again">
          {state.error}
        </p>
      )}
    </div>
  );
}
