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
  // "requesting": waiting for the browser (and the system) to hand over the microphone, which can
  // take a while or never answer; the page says so and offers a way out.
  const [state, setState] = useState<"idle" | "requesting" | "recording" | "stopped">("idle");
  const [error, setError] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const speech = useRef<SpeechRecognitionLike | null>(null);
  const chunks = useRef<Blob[]>([]);
  // Bumped by cancel / reset: a microphone that arrives after that is let go at once.
  const ask = useRef(0);
  const busy = useRef(false);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  const stopTracks = () => rec.current?.stream.getTracks().forEach((t) => t.stop());

  const start = useCallback(async () => {
    if (busy.current) return; // one request at a time
    busy.current = true;
    const token = ++ask.current;
    setError(null);
    setBlob(null);
    setState("requesting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      busy.current = false;
      if (token !== ask.current) return;
      const name = (e as { name?: string }).name;
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "没有获得麦克风权限：请在浏览器（以及系统设置）中允许使用麦克风，或改用文字作答。"
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "没有找到可用的麦克风，可以改用文字作答。"
            : name === "NotReadableError"
              ? "麦克风正被其他程序占用，关闭它后重试，或改用文字作答。"
              : "无法使用麦克风，可以重试或改用文字作答。",
      );
      setState("idle");
      return;
    }
    if (token !== ask.current) {
      // Cancelled while the browser was asking.
      stream.getTracks().forEach((t) => t.stop());
      busy.current = false;
      return;
    }
    try {
      const mimeType = MIME.find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => setBlob(new Blob(chunks.current, { type: r.mimeType || "audio/webm" }));
      r.start(1000);
      rec.current = r;
      setStartedAt(Date.now());
      setState("recording");
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      busy.current = false;
      setError("这个浏览器无法录音，可以改用文字作答。");
      setState("idle");
      return;
    }
    busy.current = false;
    // Live transcription is a bonus: if the recognizer fails, the recording carries on.
    const Ctor = transcribe ? speechCtor() : null;
    if (!Ctor) return;
    try {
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
        if (rec.current?.state === "recording" && speech.current === s) {
          try {
            s.start();
          } catch {
            /* already started */
          }
        }
      };
      s.start();
      speech.current = s;
    } catch {
      speech.current = null;
    }
  }, [transcribe]);

  /** Stop waiting for the microphone (the person answers in text instead, or tries again). */
  const cancel = useCallback(() => {
    ask.current++;
    busy.current = false;
    setState("idle");
  }, []);

  const stop = useCallback(() => {
    if (rec.current?.state === "recording") rec.current.stop();
    speech.current?.stop();
    speech.current = null;
    stopTracks();
    if (startedAt) setDurationMs(Date.now() - startedAt);
    setState("stopped");
  }, [startedAt]);

  const reset = useCallback(() => {
    ask.current++;
    busy.current = false;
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

  return { state, error, blob, durationMs, startedAt, start, stop, reset, cancel, speechAvailable: !!speechCtor() };
}
