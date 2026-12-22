"use client";

import { clsx } from "clsx";
import { Check, Dices, Pipette, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { contrast, harmonies, hexToHsv, hexToRgb, hsvToHex, hsvToRgb, randomPleasant, rgbToHex, type Hsv } from "@/lib/color";
import { isHexColor, LABEL_COLOR_NAME, LABEL_COLORS, labelColorsIn, PALETTE_HEX, type LabelColor, type PaletteColor } from "@/lib/taxonomy";
import { Disclosure } from "./disclosure";
import { Tooltip } from "./tooltip";

const RECENT_KEY = "zl:recent-colors";
const RECENT_MAX = 8;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(isHexColor).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Remembers a custom colour on this device (most recent first). */
export function rememberColor(hex: string) {
  if (!isHexColor(hex)) return;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...readRecent().filter((c) => c !== hex)].slice(0, RECENT_MAX)));
  } catch {
    /* storage unavailable */
  }
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

/**
 * The colours of topics and tags. First the tuned palette and the colours used recently on this
 * device, one tap each; behind 自定义颜色, the studio: a hue / saturation wheel with a glowing halo
 * in the current colour, a brightness rail, hex and RGB entry, harmonious suggestions, an
 * eyedropper (where the browser has one) and a dice. It starts open on a custom colour.
 * The preview shows the label as it will look in the light and dark themes: text and background
 * are derived at fixed lightness, so every pick stays legible.
 */
export function ColorPicker({ value, onChange, name = "示例" }: { value: LabelColor | null; onChange: (c: LabelColor | null) => void; name?: string }) {
  const id = useId();
  const initial = (value ? hexToHsv(isHexColor(value) ? value : PALETTE_HEX[value as PaletteColor]) : null) ?? { h: 150, s: 0.6, v: 0.55 };
  const [hsv, setHsv] = useState<Hsv>(initial);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [burst, setBurst] = useState<{ key: number; color: string } | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [canDrop, setCanDrop] = useState(false);
  const wheel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setRecent(readRecent());
      setCanDrop("EyeDropper" in window);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const hex = value && isHexColor(value) ? value : value ? PALETTE_HEX[value as PaletteColor] : hsvToHex(hsv);
  const rgb = hsvToRgb(hsv);
  const custom = value !== null && isHexColor(value);

  const commit = useCallback(
    (next: Hsv) => {
      setHsv(next);
      setHexDraft(null);
      onChange(hsvToHex(next));
    },
    [onChange],
  );
  const pop = (color: string) => setBurst((b) => ({ key: (b?.key ?? 0) + 1, color }));

  // Wheel: angle is the hue (0° at the top, clockwise), distance from the centre the saturation.
  const fromPointer = (e: { clientX: number; clientY: number }) => {
    const r = wheel.current!.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    const h = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    const s = Math.min(1, Math.hypot(x, y) / (r.width / 2));
    commit({ h, s, v: hsv.v === 0 ? 0.6 : hsv.v });
  };
  const knob = { left: `${50 + Math.sin((hsv.h * Math.PI) / 180) * hsv.s * 50}%`, top: `${50 - Math.cos((hsv.h * Math.PI) / 180) * hsv.s * 50}%` };
  const pure = hsvToHex({ h: hsv.h, s: hsv.s, v: 1 });

  const onWheelKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const d: Partial<Record<string, Hsv>> = {
      ArrowLeft: { ...hsv, h: (hsv.h - step + 360) % 360 },
      ArrowRight: { ...hsv, h: (hsv.h + step) % 360 },
      ArrowUp: { ...hsv, s: Math.min(1, hsv.s + step / 100) },
      ArrowDown: { ...hsv, s: Math.max(0, hsv.s - step / 100) },
    };
    if (d[e.key]) {
      e.preventDefault();
      commit(d[e.key]!);
    }
  };

  const setChannel = (k: "r" | "g" | "b", n: number) => {
    const next = { ...rgb, [k]: Math.max(0, Math.min(255, Number.isFinite(n) ? n : 0)) };
    commit(hexToHsv(rgbToHex(next))!);
  };

  const shownHex = hexDraft ?? hex.slice(1);
  const lightContrast = contrast(hexToRgb(hex)!, { r: 255, g: 255, b: 255 });

  return (
    <div className="space-y-4" style={{ ["--pick" as string]: hex } as CSSProperties}>
      {/* What it will look like, in both themes */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-black/5 bg-[#fbfaf7] px-3 py-3">
          <div className="mb-1.5 text-3xs tracking-wide text-[#6b6f68]">浅色主题</div>
          <Preview color={value ?? null} name={name} theme="light" />
        </div>
        <div className="rounded-xl border border-white/10 bg-[#121614] px-3 py-3">
          <div className="mb-1.5 text-3xs tracking-wide text-[#9aa39c]">深色主题</div>
          <Preview color={value ?? null} name={name} theme="dark" />
        </div>
      </div>
      <div>
        <div className="mb-2 flex h-8 items-center justify-between gap-3">
          <span className="text-xs font-medium text-ink-3">精选色</span>
          <ToolButton label="恢复默认颜色" onClick={() => onChange(null)} pressed={value === null}>
            <RotateCcw className="size-4" aria-hidden="true" />
            默认
          </ToolButton>
        </div>
        <div role="radiogroup" aria-label="精选色" className="grid grid-cols-5 justify-items-center gap-2 min-[368px]:grid-cols-10 min-[368px]:gap-0 min-[368px]:justify-items-stretch">
          {LABEL_COLORS.map((c) => (
            <Swatch
              key={c}
              color={PALETTE_HEX[c]}
              label={LABEL_COLOR_NAME[c]}
              selected={value === c}
              radio
              onPick={() => {
                setHsv(hexToHsv(PALETTE_HEX[c])!);
                onChange(c);
                pop(PALETTE_HEX[c]);
              }}
            />
          ))}
        </div>
      </div>
      {recent.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium text-ink-3">最近使用</div>
          <div className="flex flex-wrap gap-2">
            {recent.map((c) => (
              <Swatch key={c} color={c} label={c} selected={custom && value === c} onPick={() => (commit(hexToHsv(c)!), pop(c))} />
            ))}
          </div>
        </div>
      )}
      <Disclosure
        variant="card"
        className="shadow-none!"
        defaultOpen={custom}
        summary={
          <span className="flex items-center gap-2.5 text-sm">
            自定义颜色
            {custom && <span className="size-4 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]" style={{ background: hex }} aria-hidden="true" />}
          </span>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-5 pt-3">
            {/* The wheel and its halo */}
            <div className="relative mx-auto size-48 shrink-0 sm:size-52">
              <div className="zl-halo pointer-events-none absolute -inset-3 rounded-full opacity-70 blur-xl" style={{ background: `conic-gradient(from ${hsv.h}deg, var(--pick), transparent 40%, var(--pick) 70%, transparent)` }} aria-hidden="true" />
              <div
                ref={wheel}
                role="slider"
                tabIndex={0}
                aria-label="色相与饱和度"
                aria-valuemin={0}
                aria-valuemax={360}
                aria-valuenow={Math.round(hsv.h)}
                aria-valuetext={`色相 ${Math.round(hsv.h)}°，饱和度 ${Math.round(hsv.s * 100)}%`}
                onKeyDown={onWheelKey}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragging(true);
                  fromPointer(e);
                }}
                onPointerMove={(e) => dragging && fromPointer(e)}
                onPointerUp={() => {
                  setDragging(false);
                  pop(hsvToHex(hsv));
                }}
                className="relative size-full cursor-crosshair touch-none rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08),0_10px_30px_-12px_var(--pick)] outline-none focus-visible:ring-4 focus-visible:ring-pine/25"
                style={{ background: "radial-gradient(circle closest-side, #fff, transparent), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
              >
                {/* Brightness darkens the whole wheel, so what you see is what you pick. */}
                <div className="pointer-events-none absolute inset-0 rounded-full bg-black transition-opacity" style={{ opacity: 1 - hsv.v }} aria-hidden="true" />
                <span
                  className={clsx(
                    "pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25),0_4px_14px_rgb(0_0_0/0.3)]",
                    dragging ? "scale-125" : "transition-[left,top,transform] duration-300 ease-[var(--spring-smooth)]",
                  )}
                  style={{ ...knob, background: hex }}
                  aria-hidden="true"
                />
                {burst && <span key={burst.key} className="zl-color-burst pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ ...knob, ["--burst" as string]: burst.color }} aria-hidden="true" />}
              </div>
            </div>
            {/* The values: beside the wheel where there is room, else under it */}
            <div className="min-w-0 flex-1 basis-56 space-y-3">
              <div className="flex items-center gap-2">
                <label htmlFor={`${id}-hex`} className="text-xs font-medium text-ink-3">
                  HEX
                </label>
                <div className="zl-field flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2.5">
                  <span className="size-5 shrink-0 rounded-md shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]" style={{ background: hex }} aria-hidden="true" />
                  <span className="font-mono text-sm text-ink-3">#</span>
                  <input
                    id={`${id}-hex`}
                    value={shownHex}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => {
                      // Cut here, not by maxLength: a pasted value may start with #.
                      const raw = e.target.value.replace(/[^0-9a-f]/gi, "").slice(0, 6).toLowerCase();
                      setHexDraft(raw);
                      const next = raw.length === 6 || raw.length === 3 ? hexToHsv(raw) : null;
                      if (next) {
                        setHsv(next);
                        onChange(rgbToHex(hexToRgb(raw)!));
                      }
                    }}
                    onBlur={() => setHexDraft(null)}
                    aria-invalid={hexDraft !== null && !hexToRgb(hexDraft)}
                    className="min-w-0 flex-1 bg-transparent font-mono text-sm tracking-wider text-ink uppercase outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="RGB">
                {(["r", "g", "b"] as const).map((k) => (
                  <label key={k} className="zl-field relative flex h-10 items-center gap-1.5 overflow-hidden rounded-xl px-2.5">
                    <span className="text-xs font-semibold text-ink-3 uppercase">{k}</span>
                    <input
                      type="number"
                      min={0}
                      max={255}
                      value={rgb[k]}
                      aria-label={`${k.toUpperCase()} 通道`}
                      onChange={(e) => setChannel(k, e.target.valueAsNumber)}
                      className="tabular min-w-0 flex-1 bg-transparent text-right text-sm text-ink outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left transition-transform duration-300" style={{ background: k === "r" ? "#e5484d" : k === "g" ? "#30a46c" : "#3e63dd", transform: `scaleX(${rgb[k] / 255})` }} aria-hidden="true" />
                  </label>
                ))}
              </div>
              <p className="text-2xs leading-relaxed text-ink-3">
                文字颜色会按主题自动调深 / 调浅，保证可读{lightContrast < 1.6 ? "；这个颜色很浅，标签会显得淡一些" : ""}
              </p>
            </div>
          </div>

          {/* Brightness rail */}
          <div className="flex items-center gap-3">
            <span className="w-8 shrink-0 text-xs font-medium text-ink-3">明度</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(hsv.v * 100)}
              aria-label="明度"
              onChange={(e) => commit({ ...hsv, v: e.target.valueAsNumber / 100 })}
              className="zl-range h-3 flex-1"
              style={{ ["--track" as string]: `linear-gradient(90deg, #000, ${pure})`, ["--thumb" as string]: hex } as CSSProperties}
            />
            <span className="tabular w-10 shrink-0 text-right text-xs text-ink-3">{Math.round(hsv.v * 100)}%</span>
          </div>

          {/* Tools and suggestions */}
          <div className="flex flex-wrap items-center gap-2">
            <ToolButton
              label="随机一个好看的颜色"
              onClick={() => {
                const next = randomPleasant();
                commit(next);
                pop(hsvToHex(next));
              }}
            >
              <Dices className="size-4" aria-hidden="true" />
              随机
            </ToolButton>
            {canDrop && (
              <ToolButton
                label="从屏幕上吸取颜色"
                onClick={async () => {
                  try {
                    const res = await new (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper().open();
                    const next = hexToHsv(res.sRGBHex);
                    if (next) {
                      commit(next);
                      pop(res.sRGBHex);
                    }
                  } catch {
                    /* cancelled */
                  }
                }}
              >
                <Pipette className="size-4" aria-hidden="true" />
                吸管
              </ToolButton>
            )}
            <span className="ml-auto flex items-center gap-1.5" aria-label="配色建议">
              <span className="text-2xs text-ink-3">搭配</span>
              {harmonies(hsv).map((h, i) => (
                <Swatch key={i} color={hsvToHex(h.hsv)} label={`${h.name} ${hsvToHex(h.hsv)}`} onPick={() => (commit(h.hsv), pop(hsvToHex(h.hsv)))} small />
              ))}
            </span>
          </div>
        </div>
      </Disclosure>
    </div>
  );
}

function Preview({ color, name, theme }: { color: LabelColor | null; name: string; theme: "light" | "dark" }) {
  const c = color ? labelColorsIn(color, theme) : theme === "light" ? { fg: "#2f6b50", bg: "#e2edde" } : { fg: "#8fd1a8", bg: "#1c3327" };
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 truncate rounded-md px-2.5 text-xs font-medium transition-colors duration-300" style={{ color: c.fg, background: c.bg }}>
      {color && <span className="size-1.5 shrink-0 rounded-full" style={{ background: c.fg }} aria-hidden="true" />}
      <span className="truncate">{name}</span>
    </span>
  );
}

function Swatch({ color, label, selected, onPick, radio, small }: { color: string; label: string; selected?: boolean; onPick: () => void; radio?: boolean; small?: boolean }) {
  return (
    <Tooltip content={label} describes={false} touch={false}>
    <button
      type="button"
      role={radio ? "radio" : undefined}
      aria-checked={radio ? !!selected : undefined}
      aria-label={label}
      onClick={onPick}
      className={clsx(
        "zl-press relative flex shrink-0 items-center justify-center rounded-full hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine",
        small ? "size-6" : "size-8",
        selected && "ring-2 ring-offset-2 ring-offset-surface",
      )}
      style={{ background: color, ["--tw-ring-color" as string]: color } as CSSProperties}
    >
      {selected && <Check className="size-4 text-white drop-shadow" aria-hidden="true" />}
    </button>
    </Tooltip>
  );
}

function ToolButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={clsx(
        "zl-press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-meta",
        pressed ? "border-pine/40 bg-pine-soft text-pine" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
