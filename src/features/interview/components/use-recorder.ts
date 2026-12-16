"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

const MIME = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export function recordingSupported() {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

function speechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Microphone recording (MediaRecorder) with optional live speech-to-text from the browser's
 * built-in recognizer (Chrome/Edge/Safari; audio may be processed by the browser vendor).
 */
export function useRecorder({ transcribe, onText }: { transcribe: boolean; onText: (text: string) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "stopped">("idle");
  const [error, setError] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const speech = useRef<SpeechRecognitionLike | null>(null);
  const chunks = useRef<Blob[]>([]);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  const stopTracks = () => rec.current?.stream.getTracks().forEach((t) => t.stop());

  const start = useCallback(async () => {
    setError(null);
    setBlob(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MIME.find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => setBlob(new Blob(chunks.current, { type: r.mimeType || "audio/webm" }));
      r.start(1000);
      rec.current = r;
      const begin = Date.now();
      setStartedAt(begin);
      setState("recording");
      const Ctor = transcribe ? speechCtor() : null;
      if (Ctor) {
        const s = new Ctor();
        s.lang = "zh-CN";
        s.continuous = true;
        s.interimResults = false;
        s.onresult = (e) => {
          for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onTextRef.current(e.results[i][0].transcript);
        };
        s.onerror = () => {};
        s.onend = () => {
          // Recognizers stop after silence; keep listening while recording.
          if (rec.current?.state === "recording") {
            try {
              s.start();
            } catch {
              /* already started */
            }
          }
        };
        s.start();
        speech.current = s;
      }
    } catch {
      setError("无法使用麦克风：请在浏览器中允许麦克风权限，或改用文字作答。");
      setState("idle");
    }
  }, [transcribe]);

  const stop = useCallback(() => {
    if (rec.current?.state === "recording") rec.current.stop();
    speech.current?.stop();
    speech.current = null;
    stopTracks();
    if (startedAt) setDurationMs(Date.now() - startedAt);
    setState("stopped");
  }, [startedAt]);

  const reset = useCallback(() => {
    if (rec.current?.state === "recording") rec.current.stop();
    speech.current?.stop();
    stopTracks();
    rec.current = null;
    setBlob(null);
    setDurationMs(null);
    setStartedAt(null);
    setState("idle");
  }, []);

  useEffect(() => () => {
    speech.current?.stop();
    rec.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);

  return { state, error, blob, durationMs, startedAt, start, stop, reset, speechAvailable: !!speechCtor() };
}
