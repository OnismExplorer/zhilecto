import type { Utterance } from "@/lib/speech";

/**
 * Reading aloud with the browser's own voices (speechSynthesis). One text at a time: starting
 * another ends the first. Pausing stops the voice and remembers the sentence — `pause()` of the
 * browser ends the speech for good on Android — and going on starts that sentence again.
 */
export type SpeechPrefs = { rate: number; zh: string; en: string };
export type SpeechState = { id: string | null; status: "idle" | "playing" | "paused"; index: number; error: string | null };

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
const KEY = "zl:speech";
const IDLE: SpeechState = { id: null, status: "idle", index: 0, error: null };
/** Without a sound by then, there is no voice on the device (some take a moment to load). */
const SILENT_MS = 6000;
const NO_VOICE = "这台设备没有可用的朗读声音，请在系统设置里安装中文语音。";

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";

export function readSpeechPrefs(): SpeechPrefs {
  const defaults = { rate: 1, zh: "", en: "" };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<SpeechPrefs>;
    return { ...defaults, ...saved, rate: SPEECH_RATES.includes(saved.rate as 1) ? saved.rate! : 1 };
  } catch {
    return defaults;
  }
}
export function saveSpeechPrefs(prefs: SpeechPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable: the choice holds until the page is left */
  }
}

let state: SpeechState = IDLE;
const listeners = new Set<() => void>();
export const speechState = () => state;
export const idleState = () => IDLE;
export function onSpeech(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function set(next: SpeechState) {
  state = next;
  listeners.forEach((l) => l());
}

let run = 0;
/** A sentence was read to its end since the page was opened: there is a voice. */
let heard = false;
let queue: Utterance[] = [];
let ended: (() => void) | undefined;
// Chrome forgets an utterance nothing refers to, and its end is then never reported.
let current: SpeechSynthesisUtterance | null = null;
let silence: ReturnType<typeof setTimeout> | undefined;

function voiceFor(lang: Utterance["lang"], prefs: SpeechPrefs) {
  const uri = lang === "zh-CN" ? prefs.zh : prefs.en;
  return uri ? speechSynthesis.getVoices().find((v) => v.voiceURI === uri) : undefined;
}

function halt() {
  run++;
  clearTimeout(silence);
  current = null;
  // Only when there is something to end: a needless cancel() swallows the next speak() in some browsers.
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
}

function fail(error: string) {
  halt();
  set({ ...IDLE, id: state.id, error });
}

function say(index: number) {
  const mine = run, item = queue[index];
  clearTimeout(silence);
  if (!item) {
    const done = ended;
    current = null;
    set(IDLE);
    done?.();
    return;
  }
  const prefs = readSpeechPrefs();
  const u = new SpeechSynthesisUtterance(item.text);
  u.lang = item.lang;
  u.rate = prefs.rate;
  const voice = voiceFor(item.lang, prefs);
  if (voice) u.voice = voice;
  u.onstart = () => mine === run && clearTimeout(silence);
  u.onend = () => {
    if (mine !== run) return;
    heard = true;
    say(index + 1);
  };
  u.onerror = (e) => {
    if (mine !== run) return;
    if (e.error === "not-allowed") fail("浏览器没有允许播放声音，请再点一次。");
    else if (e.error === "network") fail("这个声音需要联网，请检查网络，或在设置里换一个声音。");
    // One sentence the voice cannot say is passed over; without a voice every one fails (Chromium: "synthesis-failed").
    else if (heard && e.error !== "language-unavailable" && e.error !== "voice-unavailable" && e.error !== "synthesis-unavailable") say(index + 1);
    else fail(NO_VOICE);
  };
  current = u;
  set({ id: state.id, status: "playing", index, error: null });
  silence = setTimeout(() => mine === run && !speechSynthesis.speaking && fail(NO_VOICE), SILENT_MS);
  speechSynthesis.speak(current);
}

/** Reads a text; must be called from a tap or key press the first time (browsers require it). */
export function startSpeech(id: string, items: Utterance[], onEnd?: () => void) {
  if (!speechSupported()) return;
  halt();
  queue = items;
  ended = onEnd;
  state = { ...IDLE, id };
  say(0);
}
export function pauseSpeech() {
  if (state.status !== "playing") return;
  halt();
  set({ ...state, status: "paused" });
}
export function resumeSpeech() {
  if (state.status === "paused") say(state.index);
}
/** Ends the speech (only the one with this id, when given). */
export function stopSpeech(id?: string) {
  if (state.id === null || (id !== undefined && state.id !== id)) return;
  halt();
  set(IDLE);
}
/** Reads the sentence again with the settings as they are now. */
export function restartSentence() {
  if (state.status !== "playing") return;
  const { index } = state;
  halt();
  say(index);
}
