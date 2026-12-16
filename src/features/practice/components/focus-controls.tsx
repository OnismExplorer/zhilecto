"use client";

import { clsx } from "clsx";
import { Trees } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { AMBIENT_LABEL, chime, startAmbient, type AmbientKind } from "../ambient";

type Sound = AmbientKind | "off";
type Prefs = { sound: Sound; volume: number; minutes: number };
const KEY = "zl:focus";
const DEFAULTS: Prefs = { sound: "off", volume: 0.5, minutes: 0 };

function readPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * 林间专注 in the practice header: ambient sound (rain, wind, a brook) at a chosen volume and an
 * optional focus timer that ends with a chime. Sound starts from a tap (browsers require it) and
 * never by itself on a later visit; the choices are remembered on this device.
 */
export function FocusControls() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [playing, setPlaying] = useState<AmbientKind | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sound = useRef<ReturnType<typeof startAmbient> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setPrefs(readPrefs()), 0);
    return () => {
      clearTimeout(t);
      sound.current?.stop();
    };
  }, []);

  const save = (next: Partial<Prefs>) => {
    const p = { ...prefs, ...next };
    setPrefs(p);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...p, sound: p.sound }));
    } catch {
      /* storage unavailable */
    }
    return p;
  };
  const play = (s: Sound, volume: number) => {
    sound.current?.stop();
    sound.current = s === "off" ? null : startAmbient(s, volume);
    setPlaying(s === "off" ? null : s);
  };

  // The timer: a tick a second while it runs; at the end a chime, the sound fades, a note.
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= endsAt) {
        clearInterval(id);
        setEndsAt(null);
        chime(prefs.volume);
        sound.current?.stop();
        sound.current = null;
        setPlaying(null);
        toast({ tone: "success", title: `专注 ${prefs.minutes} 分钟，完成了`, description: "站起来活动一下，看看远处，再回来继续。" });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [endsAt, prefs.minutes, prefs.volume, toast]);

  const active = !!playing || !!endsAt;
  const left = endsAt ? endsAt - now : 0;
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={active ? `林间专注：${playing ? AMBIENT_LABEL[playing] : "计时中"}` : "林间专注"}
        title="林间专注：环境声与专注计时"
        className={clsx("relative h-11 px-2.5", active && "text-pine")}
      >
        <Trees className="size-[18px]" aria-hidden="true" />
        {endsAt ? (
          <span className="tabular hidden text-xs font-medium sm:inline">{mmss(left)}</span>
        ) : (
          playing && <span className="hidden text-xs sm:inline">{AMBIENT_LABEL[playing]}</span>
        )}
        {/* Phones: a dot says it is on (no room for the time). */}
        {active && <span className="absolute top-2 right-1.5 size-1.5 rounded-full bg-pine sm:hidden" aria-hidden="true" />}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="林间专注"
        description="戴上耳机，让一点自然的声音挡住周围的杂音；也可以给这一段复习定个时。"
        size="sm"
      >
        <div className="space-y-6 py-1">
          <div>
            <p className="mb-2.5 text-sm font-medium">环境声</p>
            <Segmented
              full
              aria-label="环境声"
              value={playing ?? "off"}
              onChange={(v) => {
                const p = save({ sound: v });
                play(v, p.volume);
              }}
              options={[
                { value: "off", label: "安静" },
                { value: "rain", label: "细雨" },
                { value: "wind", label: "林风" },
                { value: "stream", label: "溪流" },
              ]}
            />
          </div>
          <div className="flex items-center gap-3">
            <label htmlFor="focus-volume" className="w-10 shrink-0 text-sm font-medium">
              音量
            </label>
            <input
              id="focus-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(prefs.volume * 100)}
              onChange={(e) => {
                const v = e.target.valueAsNumber / 100;
                save({ volume: v });
                sound.current?.setVolume(v);
              }}
              className="zl-range h-2.5 flex-1"
              style={{ ["--track" as string]: `linear-gradient(90deg, var(--pine) ${prefs.volume * 100}%, var(--paper-2) ${prefs.volume * 100}%)`, ["--thumb" as string]: "var(--pine)" } as CSSProperties}
            />
          </div>
          <div>
            <p className="mb-2.5 text-sm font-medium">专注计时</p>
            <Segmented
              full
              aria-label="专注计时"
              value={endsAt ? String(prefs.minutes) : "0"}
              onChange={(v) => {
                const m = Number(v);
                save({ minutes: m });
                setNow(Date.now());
                setEndsAt(m ? Date.now() + m * 60_000 : null);
              }}
              options={[
                { value: "0", label: "不计时" },
                { value: "15", label: "15 分钟" },
                { value: "25", label: "25 分钟" },
                { value: "45", label: "45 分钟" },
              ]}
            />
            <p className="mt-2 text-xs text-ink-3">{endsAt ? `还剩 ${mmss(left)}，到时会轻响一声提醒你休息。` : "到时会轻响一声，提醒你起来活动一下。"}</p>
          </div>
        </div>
      </Dialog>
    </>
  );
}
