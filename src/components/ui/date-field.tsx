"use client";

import { clsx } from "clsx";
import { ArrowRight, CalendarClock, CalendarDays, CalendarRange, CornerDownLeft, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  addDays,
  addMonths,
  daysBetween,
  formatClock,
  formatDay,
  fromKey,
  parseNatural,
  relativeDay,
  toKey,
  weekdayName,
  type Clock,
  type DayKey,
  type Prefer,
} from "@/lib/date-parse";
import { usePresence } from "@/lib/motion/presence";
import { useSwipeNav } from "@/lib/motion/swipe";
import { Calendar } from "./calendar";
import { controlClass } from "./control";
import { Dialog } from "./dialog";
import { Portal, useAnchoredPosition, useDismiss, useIsCompact } from "./overlay";

/*
 * Date fields. What they share with Ant Design's pickers is the idea of the thing: a field you can
 * type into as well as pick from, a panel that climbs from days to months to years, presets for
 * the dates people actually want, and a range that shows itself while it is being chosen. What is
 * theirs: the field reads dates the way people say them (明天、下周三、3 天后、月底、今晚 8 点)
 * and shows what it understood before anything is committed; every picked day says how far away
 * it is (5 天后); time is chosen on wheels under a lens; and the panel moves (see calendar.tsx).
 * On phones the panel is a bottom sheet, and a sideways swipe turns the month.
 */

const firstOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const shortDay = (d: Date) => `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
const sameYear = (d: Date) => d.getFullYear() === new Date().getFullYear();
const dayLabel = (d: Date) => (sameYear(d) ? shortDay(d) : formatDay(d));
const dotted = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;

export type DatePreset = { label: string; date: (today: Date) => Date };
export type RangePreset = { label: string; range: (today: Date) => [Date, Date] };

const FUTURE_PRESETS: DatePreset[] = [
  { label: "今天", date: (t) => t },
  { label: "明天", date: (t) => addDays(t, 1) },
  { label: "下周一", date: (t) => addDays(t, 7 - ((t.getDay() + 6) % 7)) },
  { label: "一个月后", date: (t) => addMonths(t, 1) },
];
const PAST_PRESETS: DatePreset[] = [
  { label: "今天", date: (t) => t },
  { label: "昨天", date: (t) => addDays(t, -1) },
  { label: "一周前", date: (t) => addDays(t, -7) },
  { label: "一个月前", date: (t) => addMonths(t, -1) },
];
export const RANGE_PRESETS: RangePreset[] = [
  { label: "今天", range: (t) => [t, t] },
  { label: "最近 7 天", range: (t) => [addDays(t, -6), t] },
  { label: "最近 30 天", range: (t) => [addDays(t, -29), t] },
  { label: "本月", range: (t) => [firstOf(t), new Date(t.getFullYear(), t.getMonth() + 1, 0)] },
  { label: "上个月", range: (t) => [addMonths(firstOf(t), -1), new Date(t.getFullYear(), t.getMonth(), 0)] },
  { label: "今年", range: (t) => [new Date(t.getFullYear(), 0, 1), new Date(t.getFullYear(), 11, 31)] },
];

function useToday() {
  // A field can stay open across midnight; read the day when it is opened (see `open`).
  const [today, setToday] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  });
  const refresh = useCallback(() => {
    const n = new Date();
    setToday((t) => (t.getDate() === n.getDate() && t.getMonth() === n.getMonth() ? t : new Date(n.getFullYear(), n.getMonth(), n.getDate())));
  }, []);
  return [today, refresh] as const;
}

/**
 * The panel: a popover under the field, or a bottom sheet on phones. Closes on Escape and on a
 * press outside the field and the panel.
 */
function PickerPanel({
  id,
  open,
  onClose,
  anchor,
  title,
  compact,
  children,
  label,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  title: string;
  compact: boolean;
  children: ReactNode;
  label: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(open && !compact, 160);
  useDismiss(open && !compact, onClose, useMemo(() => [anchor, panel], [anchor]));
  useAnchoredPosition(anchor, panel, mounted);
  if (compact) {
    return (
      <Dialog open={open} onClose={onClose} title={title} size="sm">
        <div id={id} className="flex flex-col items-center pb-2">
          {children}
        </div>
      </Dialog>
    );
  }
  if (!mounted) return null;
  return (
    <Portal>
      <div ref={panel} id={id} role="dialog" aria-label={label} data-state={state} className="zl-overlay zl-popover fixed z-[80]" onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}>
        {children}
      </div>
    </Portal>
  );
}

/** What was typed, as the field reads it: shown above the calendar until it is confirmed. */
function TypedHint({ text, parsed, allowed, time }: { text: string; parsed: Date | null; allowed: boolean; time?: Clock | null }) {
  const today = new Date();
  return (
    <div key={parsed ? toKey(parsed) + (time ? formatClock(time) : "") : "none"} className="zl-hint-in mb-2 flex min-h-9 items-center gap-2 rounded-xl bg-paper-2 px-3 py-1.5 text-sm" aria-live="polite">
      {parsed && allowed ? (
        <>
          <span className="max-w-[6rem] truncate text-ink-3">“{text.trim()}”</span>
          <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span className="font-medium text-ink">
            {dayLabel(parsed)} {weekdayName(parsed)}
            {time && ` ${formatClock(time)}`}
          </span>
          <span className="text-xs text-pine">{relativeDay(parsed, today)}</span>
          <CornerDownLeft className="ml-auto size-3.5 shrink-0 text-ink-3" aria-label="回车确认" />
        </>
      ) : parsed ? (
        <span className="text-again">{dayLabel(parsed)} 不在可选范围内</span>
      ) : (
        <span className="text-ink-3">试试：明天、下周三、3 天后、月底、12.25</span>
      )}
    </div>
  );
}

function Status({ children }: { children: ReactNode }) {
  return <div className="flex min-h-8 items-center gap-2 text-xs text-ink-3 tabular">{children}</div>;
}

function Presets<T extends { label: string }>({ items, onPick, active }: { items: T[]; onPick: (p: T) => void; active?: (p: T) => boolean }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="快捷选择">
      {items.map((p) => (
        <button key={p.label} type="button" className="zl-chip zl-press" data-on={active?.(p) || undefined} onClick={() => onPick(p)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** A calendar that, on phones, turns the month with a sideways swipe. */
function SwipeCalendar(props: Parameters<typeof Calendar>[0] & { compact: boolean }) {
  const { compact, ...rest } = props;
  const swipe = useSwipeNav({ onPrev: () => rest.onView(addMonths(rest.view, -1)), onNext: () => rest.onView(addMonths(rest.view, 1)), enabled: compact });
  return (
    <div ref={swipe} className="w-full max-w-[20rem]">
      <Calendar {...rest} className={clsx(compact && "mx-auto w-full", rest.className)} />
    </div>
  );
}

type FieldShellProps = {
  id?: string;
  icon: ReactNode;
  input: ReactNode;
  clear?: (() => void) | null;
  anchor: RefObject<HTMLDivElement | null>;
  open: boolean;
  className?: string;
  children?: ReactNode;
};
function FieldShell({ icon, input, clear, anchor, open, className, children }: FieldShellProps) {
  return (
    <div ref={anchor} data-open={open || undefined} className={clsx(controlClass, "relative flex h-11 items-center gap-2 pr-1.5", className)}>
      <span className="shrink-0 text-ink-3" aria-hidden="true">
        {icon}
      </span>
      {input}
      {children}
      {clear && (
        <button type="button" onClick={clear} aria-label="清除" className="zl-press flex size-7 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 hover:text-ink">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const inputClass = "min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-ink-3 focus:outline-none tabular";

/**
 * A day ("YYYY-MM-DD" or ""). Type it (明天、下周五、12.25) or pick it; `prefer` decides which
 * way a date without its year or week leans, and which presets are offered.
 */
export function DateField({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = "选择日期，或输入“下周五”",
  clearable = true,
  prefer = "future",
  presets,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  clearable?: boolean;
  prefer?: Prefer;
  presets?: DatePreset[];
}) {
  const compact = useIsCompact();
  const panelId = useId();
  const [today, refreshToday] = useToday();
  const selected = fromKey(value);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [view, setView] = useState(() => firstOf(selected ?? new Date()));
  const [hover, setHover] = useState<DayKey | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const allowed = (k: DayKey) => (!min || k >= min) && (!max || k <= max);

  const typed = draft?.trim() ? parseNatural(draft, today, { prefer }) : null;
  const typedKey = typed && allowed(toKey(typed.date)) ? toKey(typed.date) : null;
  // Typing a date that can be chosen brings its month into view.
  const [seen, setSeen] = useState<DayKey | null>(null);
  if (typedKey !== seen) {
    setSeen(typedKey);
    if (typedKey && typed && firstOf(typed.date).getTime() !== view.getTime()) setView(firstOf(typed.date));
  }

  const show = () => {
    if (open) return;
    refreshToday();
    setView(firstOf(selected ?? new Date()));
    setOpen(true);
  };
  const close = useCallback(() => {
    setOpen(false);
    setDraft(null);
    setHover(null);
  }, []);
  const commit = (k: DayKey) => {
    onChange(k);
    close();
    if (!compact) input.current?.focus();
  };
  const list = presets ?? (prefer === "past" ? PAST_PRESETS : FUTURE_PRESETS);
  const about = fromKey(hover) ?? (typedKey ? fromKey(typedKey) : selected);

  return (
    <>
      <FieldShell
        anchor={anchor}
        open={open}
        icon={<CalendarDays className="size-4" />}
        clear={clearable && value ? () => (onChange(""), setDraft(null)) : null}
        input={
          <input
            ref={input}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={panelId}
            aria-haspopup="dialog"
            autoComplete="off"
            readOnly={compact}
            inputMode={compact ? "none" : undefined}
            className={clsx(inputClass, compact && "cursor-pointer")}
            placeholder={placeholder}
            value={draft ?? (selected ? `${formatDay(selected)}  ${weekdayName(selected)}` : "")}
            onFocus={(e) => {
              if (!compact) show();
              e.currentTarget.select();
            }}
            onClick={show}
            onChange={(e) => {
              setDraft(e.target.value);
              show();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (typedKey) commit(typedKey);
                else if (draft !== null && !draft.trim() && clearable) {
                  onChange("");
                  close();
                }
              } else if (e.key === "ArrowDown" && open) {
                e.preventDefault();
                document.querySelector<HTMLElement>(".zl-popover .zl-cal-day[tabindex='0']")?.focus();
              } else if (e.key === "Escape") {
                close();
              } else if (e.key === "Tab") {
                if (typedKey) onChange(typedKey);
                close();
              }
            }}
            onBlur={(e) => {
              if (compact || e.relatedTarget instanceof Node && document.querySelector(".zl-popover")?.contains(e.relatedTarget)) return;
              if (draft !== null) {
                if (typedKey) onChange(typedKey);
                else if (!draft.trim() && clearable) onChange("");
              }
              close();
            }}
          />
        }
      />
      <PickerPanel id={panelId} open={open} onClose={close} anchor={anchor} compact={compact} title="选择日期" label="选择日期">
        <div className={clsx(!compact && "w-[20rem] p-3")}>
          {draft?.trim() && !compact && <TypedHint text={draft} parsed={typed?.date ?? null} allowed={!!typedKey} />}
          <SwipeCalendar
            compact={compact}
            view={view}
            onView={setView}
            selected={value || null}
            ghost={typedKey !== value ? typedKey : null}
            onPick={commit}
            onHover={setHover}
            disabled={min || max ? (k) => !allowed(k) : undefined}
          />
          <div className="mt-2 w-full space-y-2 border-t border-line pt-2.5">
            <Presets items={list} active={(p) => !!value && toKey(p.date(today)) === value} onPick={(p) => allowed(toKey(p.date(today))) && commit(toKey(p.date(today)))} />
            <Status>
              {about ? (
                <>
                  <span className="text-ink-2">
                    {dayLabel(about)} {weekdayName(about)}
                  </span>
                  <span className="text-pine">· {relativeDay(about, today)}</span>
                </>
              ) : (
                <span>可以直接输入：明天、下周三、月底</span>
              )}
            </Status>
          </div>
        </div>
      </PickerPanel>
    </>
  );
}

// ---------------------------------------------------------------------------
// Time wheels
// ---------------------------------------------------------------------------

const ITEM = 36; // px, .zl-wheel-item height (2.25rem)

/**
 * A column of values that scrolls under the lens: scroll, drag or flick it and the value that
 * comes to rest in the lens is chosen; click a value and it glides into the lens; arrow keys step.
 */
function Wheel({ values, value, onChange, label, format }: { values: number[]; value: number; onChange: (v: number) => void; label: string; format: (v: number) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const fromScroll = useRef(false);
  const settle = useRef(0);
  const index = Math.max(0, values.indexOf(value));
  const first = useRef(true);
  // Only a turn by hand chooses a value. While the wheel is on its way to a value set elsewhere
  // (typed, a preset), where it happens to stand says nothing; a hand on it ends that.
  const heading = useRef(false);
  const byHand = () => {
    heading.current = false;
  };
  // Where it stands is read a moment after it stops: by then the value may be another, or the
  // panel gone (a detached wheel reads as its first value).
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => {
    latest.current = { value, onChange };
  });
  useEffect(() => () => clearTimeout(settle.current), []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    heading.current = Math.round(el.scrollTop / ITEM) !== index;
    el.scrollTo({ top: index * ITEM, behavior: first.current ? "instant" : "smooth" });
    first.current = false;
  }, [index]);

  return (
    <div className="relative isolate">
      <div
        ref={ref}
        role="listbox"
        tabIndex={0}
        aria-label={label}
        aria-activedescendant={`${label}-${value}`}
        className="zl-wheel"
        onScroll={(e) => {
          const el = e.currentTarget;
          clearTimeout(settle.current);
          settle.current = window.setTimeout(() => {
            const i = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM)));
            if (values[i] === latest.current.value) heading.current = false;
            else if (!heading.current) {
              fromScroll.current = true;
              latest.current.onChange(values[i]);
            }
          }, 90);
        }}
        onWheel={byHand}
        onPointerDown={byHand}
        onTouchStart={byHand}
        onKeyDown={(e) => {
          const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const i = Math.min(values.length - 1, Math.max(0, index + d));
          onChange(values[i]);
        }}
      >
        <div className="zl-wheel-pad" aria-hidden="true" />
        {values.map((v) => (
          <button
            key={v}
            id={`${label}-${v}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={v === value}
            data-on={v === value || undefined}
            className="zl-wheel-item"
            onClick={() => onChange(v)}
          >
            {format(v)}
          </button>
        ))}
        <div className="zl-wheel-pad" aria-hidden="true" />
      </div>
      <div className="zl-wheel-lens" aria-hidden="true" />
    </div>
  );
}

function TimeWheels({ time, onChange, minuteStep }: { time: Clock; onChange: (t: Clock) => void; minuteStep: number }) {
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const minutes = useMemo(() => {
    const list = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
    return list.includes(time.m) ? list : [...list, time.m].sort((a, b) => a - b);
  }, [minuteStep, time.m]);
  const two = (v: number) => String(v).padStart(2, "0");
  return (
    <div className="zl-wheels flex items-center gap-1">
      <Wheel label="时" values={hours} value={time.h} onChange={(h) => onChange({ ...time, h })} format={two} />
      <span className="pb-0.5 text-lg font-semibold text-ink-3" aria-hidden="true">
        :
      </span>
      <Wheel label="分" values={minutes} value={time.m} onChange={(m) => onChange({ ...time, m })} format={two} />
    </div>
  );
}

const splitLocal = (v: string): { day: DayKey | null; time: Clock | null } => {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v);
  return m ? { day: m[1], time: { h: Number(m[2]), m: Number(m[3]) } } : { day: null, time: null };
};
const joinLocal = (day: DayKey, t: Clock) => `${day}T${formatClock(t)}`;

/**
 * A day and a time, as a local "YYYY-MM-DDTHH:mm" (the format of <input type="datetime-local">)
 * or "". Type it (明天 9 点、下周一下午 3 点半、今晚 8 点) or pick the day and turn the wheels.
 */
export function DateTimeField({
  id,
  value,
  onChange,
  placeholder = "选择时间，或输入“明天 9 点”",
  clearable = true,
  prefer = "future",
  defaultTime = { h: 9, m: 0 },
  minuteStep = 5,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  clearable?: boolean;
  prefer?: Prefer;
  defaultTime?: Clock;
  minuteStep?: number;
}) {
  const compact = useIsCompact();
  const panelId = useId();
  const [today, refreshToday] = useToday();
  const { day, time } = splitLocal(value);
  const selected = fromKey(day);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [view, setView] = useState(() => firstOf(selected ?? new Date()));
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const typed = draft?.trim() ? parseNatural(draft, today, { prefer, withTime: true }) : null;
  const typedValue = typed ? joinLocal(toKey(typed.date), typed.time ?? time ?? defaultTime) : null;
  const [seen, setSeen] = useState<string | null>(null);
  if (typedValue !== seen) {
    setSeen(typedValue);
    if (typed && firstOf(typed.date).getTime() !== view.getTime()) setView(firstOf(typed.date));
  }

  const show = () => {
    if (open) return;
    refreshToday();
    setView(firstOf(selected ?? new Date()));
    setOpen(true);
  };
  const close = useCallback(() => {
    setOpen(false);
    setDraft(null);
  }, []);
  const t = time ?? defaultTime;
  const now = new Date();
  const presets: { label: string; at: () => string }[] = [
    { label: "此刻", at: () => joinLocal(toKey(now), { h: now.getHours(), m: now.getMinutes() }) },
    { label: "今晚 20:00", at: () => joinLocal(toKey(today), { h: 20, m: 0 }) },
    { label: "明早 9:00", at: () => joinLocal(toKey(addDays(today, 1)), { h: 9, m: 0 }) },
    { label: "下周一 9:00", at: () => joinLocal(toKey(addDays(today, 7 - ((today.getDay() + 6) % 7))), { h: 9, m: 0 }) },
  ];

  return (
    <>
      <FieldShell
        anchor={anchor}
        open={open}
        icon={<CalendarClock className="size-4" />}
        clear={clearable && value ? () => (onChange(""), setDraft(null)) : null}
        input={
          <input
            ref={input}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={panelId}
            aria-haspopup="dialog"
            autoComplete="off"
            readOnly={compact}
            inputMode={compact ? "none" : undefined}
            className={clsx(inputClass, compact && "cursor-pointer")}
            placeholder={placeholder}
            value={draft ?? (selected && time ? `${dayLabel(selected)} ${weekdayName(selected)}  ${formatClock(time)}` : "")}
            onFocus={(e) => {
              if (!compact) show();
              e.currentTarget.select();
            }}
            onClick={show}
            onChange={(e) => {
              setDraft(e.target.value);
              show();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (typedValue) {
                  onChange(typedValue);
                  close();
                }
                else if (draft !== null && !draft.trim() && clearable) {
                  onChange("");
                  close();
                }
              } else if (e.key === "Escape") close();
              else if (e.key === "Tab") {
                if (typedValue) onChange(typedValue);
                close();
              }
            }}
            onBlur={(e) => {
              if (compact || e.relatedTarget instanceof Node && document.querySelector(".zl-popover")?.contains(e.relatedTarget)) return;
              if (draft !== null) {
                if (typedValue) onChange(typedValue);
                else if (!draft.trim() && clearable) onChange("");
              }
              close();
            }}
          />
        }
      />
      <PickerPanel id={panelId} open={open} onClose={close} anchor={anchor} compact={compact} title="选择时间" label="选择日期和时间">
        <div className={clsx(!compact && "p-3")}>
          {draft?.trim() && !compact && <TypedHint text={draft} parsed={typed?.date ?? null} allowed={!!typed} time={typed?.time ?? t} />}
          <div className={clsx("flex", compact ? "flex-col items-center gap-3" : "items-start gap-3")}>
            <SwipeCalendar
              compact={compact}
              view={view}
              onView={setView}
              selected={day}
              ghost={typed && toKey(typed.date) !== day ? toKey(typed.date) : null}
              onPick={(k) => onChange(joinLocal(k, t))}
            />
            <div className={clsx(!compact && "border-l border-line pl-3 pt-9")}>
              <TimeWheels time={t} minuteStep={minuteStep} onChange={(nt) => onChange(joinLocal(day ?? toKey(today), nt))} />
            </div>
          </div>
          <div className="mt-2 w-full space-y-2 border-t border-line pt-2.5">
            <Presets items={presets} onPick={(p) => onChange(p.at())} active={(p) => p.at() === value} />
            <div className="flex items-center gap-2">
              <Status>
                {selected ? (
                  <>
                    <span className="text-ink-2">
                      {dayLabel(selected)} {weekdayName(selected)} {formatClock(t)}
                    </span>
                    <span className="text-pine">· {relativeDay(selected, today)}</span>
                  </>
                ) : (
                  <span>可以直接输入：明天 9 点、今晚 8 点</span>
                )}
              </Status>
              <button type="button" className="zl-press ml-auto rounded-lg bg-pine px-3 py-1.5 text-sm font-medium text-on-pine hover:bg-pine-hover" onClick={() => (close(), input.current?.focus())}>
                完成
              </button>
            </div>
          </div>
        </div>
      </PickerPanel>
    </>
  );
}

// ---------------------------------------------------------------------------
// Range
// ---------------------------------------------------------------------------

export type DateRange = { start: string; end: string };

/**
 * Two days, start and end inclusive (each "YYYY-MM-DD" or ""). Click the start, then the end;
 * while the end is being chosen the band follows the pointer. A bar under the field slides to
 * the end being chosen. Presets sit beside two linked months (one month on phones).
 */
export function DateRangeField({
  id,
  value,
  onChange,
  min,
  max,
  presets = RANGE_PRESETS,
  prefer = "past",
  className,
}: {
  id?: string;
  value: DateRange;
  onChange: (v: DateRange) => void;
  min?: string;
  max?: string;
  presets?: RangePreset[];
  prefer?: Prefer;
  className?: string;
}) {
  const compact = useIsCompact();
  const panelId = useId();
  const [today, refreshToday] = useToday();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<"start" | "end">("start");
  const [draft, setDraft] = useState<{ which: "start" | "end"; text: string } | null>(null);
  const [hover, setHover] = useState<DayKey | null>(null);
  const start = fromKey(value.start);
  const end = fromKey(value.end);
  const [view, setView] = useState(() => firstOf(addMonths(end ?? today, compact ? 0 : -1)));
  const anchor = useRef<HTMLDivElement>(null);
  const inputs = { start: useRef<HTMLInputElement>(null), end: useRef<HTMLInputElement>(null) };
  const bar = useRef<HTMLSpanElement>(null);
  const allowed = (k: DayKey) => (!min || k >= min) && (!max || k <= max);

  const typed = draft?.text.trim() ? parseNatural(draft.text, today, { prefer }) : null;
  const typedKey = typed && allowed(toKey(typed.date)) ? toKey(typed.date) : null;

  // The bar under the active end.
  useLayoutEffect(() => {
    const el = inputs[active].current;
    const b = bar.current;
    if (!el || !b) return;
    b.style.translate = `${el.offsetLeft}px 0`;
    b.style.width = `${el.offsetWidth}px`;
  });

  const show = (which: "start" | "end") => {
    setActive(which);
    if (open) return;
    refreshToday();
    if (compact) setView(firstOf((which === "end" ? end ?? start : start) ?? today));
    else {
      // Two months: the start's on the left (today on the right when nothing is chosen), moved
      // on when the end being chosen lies beyond the right-hand month.
      let left = firstOf(start ?? addMonths(today, -1));
      if (which === "end" && end && firstOf(end) > addMonths(left, 1)) left = firstOf(addMonths(end, -1));
      setView(left);
    }
    setOpen(true);
  };
  const close = useCallback(() => {
    setOpen(false);
    setDraft(null);
    setHover(null);
  }, []);

  const pick = (k: DayKey) => {
    if (active === "start" || !value.start) {
      onChange({ start: k, end: value.end && k > value.end ? "" : value.end });
      setActive("end");
      inputs.end.current?.focus({ preventScroll: true });
    } else {
      onChange(k < value.start ? { start: k, end: value.start } : { start: value.start, end: k });
      close();
    }
  };
  const commitTyped = (which: "start" | "end") => {
    if (!draft || draft.which !== which) return;
    if (typedKey) {
      const next = { ...value, [which]: typedKey };
      onChange(next.start && next.end && next.start > next.end ? { start: next.end, end: next.start } : next);
    } else if (!draft.text.trim()) onChange({ ...value, [which]: "" });
    setDraft(null);
  };
  const count = start && end ? daysBetween(start, end) + 1 : null;

  const endInput = (which: "start" | "end") => {
    const d = which === "start" ? start : end;
    return (
      <input
        ref={inputs[which]}
        id={which === "start" ? id : undefined}
        type="text"
        role="combobox"
        aria-expanded={open && active === which}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={which === "start" ? "开始日期" : "结束日期"}
        autoComplete="off"
        readOnly={compact}
        inputMode={compact ? "none" : undefined}
        placeholder={which === "start" ? "开始日期" : "结束日期"}
        className={clsx(inputClass, "w-[6.5rem] flex-none", compact && "cursor-pointer")}
        value={draft?.which === which ? draft.text : d ? dotted(d) : ""}
        onFocus={(e) => {
          if (!compact) show(which);
          else setActive(which);
          e.currentTarget.select();
        }}
        onClick={() => show(which)}
        onChange={(e) => {
          setDraft({ which, text: e.target.value });
          show(which);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitTyped(which);
            if (which === "start") inputs.end.current?.focus();
            else close();
          } else if (e.key === "Escape") close();
        }}
        onBlur={(e) => {
          if (compact) return;
          commitTyped(which);
          const to = e.relatedTarget as Node | null;
          if (to && (anchor.current?.contains(to) || document.querySelector(".zl-popover")?.contains(to))) return;
          close();
        }}
      />
    );
  };

  const calendarProps = {
    range: { start: value.start || null, end: value.end || null, preview: active === "end" && value.start && !value.end ? hover : null },
    ghost: typedKey,
    onPick: pick,
    onHover: setHover,
    disabled: min || max ? (k: DayKey) => !allowed(k) : undefined,
  };
  const presetOn = (p: RangePreset) => {
    const [a, b] = p.range(today);
    return toKey(a) === value.start && toKey(b) === value.end;
  };
  const applyPreset = (p: RangePreset) => {
    const [a, b] = p.range(today);
    onChange({ start: toKey(a), end: toKey(b) });
    close();
  };

  return (
    <>
      <FieldShell
        anchor={anchor}
        open={open}
        className={clsx("w-auto", className)}
        icon={<CalendarRange className="size-4" />}
        clear={value.start || value.end ? () => onChange({ start: "", end: "" }) : null}
        input={
          <>
            {endInput("start")}
            <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            {endInput("end")}
          </>
        }
      >
        <span ref={bar} className="zl-range-bar" data-on={open || undefined} aria-hidden="true" />
      </FieldShell>
      <PickerPanel id={panelId} open={open} onClose={close} anchor={anchor} compact={compact} title="选择日期范围" label="选择日期范围">
        <div className={clsx(!compact && "flex p-3")}>
          {!compact && (
            <div className="mr-3 flex w-24 shrink-0 flex-col gap-0.5 border-r border-line pr-3" role="group" aria-label="快捷选择">
              {presets.map((p) => (
                <button key={p.label} type="button" data-on={presetOn(p) || undefined} onClick={() => applyPreset(p)} className="zl-press rounded-lg px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-pine-soft hover:text-pine data-[on]:bg-pine-soft data-[on]:font-medium data-[on]:text-pine">
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <div className="min-w-0">
            {compact && (
              <div className="mb-3">
                <Presets items={presets} onPick={applyPreset} active={presetOn} />
              </div>
            )}
            {draft?.text.trim() && !compact && <TypedHint text={draft.text} parsed={typed?.date ?? null} allowed={!!typedKey} />}
            {compact ? (
              <SwipeCalendar compact view={view} onView={setView} {...calendarProps} />
            ) : (
              <div className="flex gap-4">
                <Calendar view={view} onView={setView} arrows={{ next: false }} outside="hide" {...calendarProps} />
                <Calendar view={addMonths(view, 1)} onView={(v) => setView(addMonths(v, -1))} arrows={{ prev: false }} outside="hide" {...calendarProps} />
              </div>
            )}
            <div className="mt-2 border-t border-line pt-2.5">
              <Status>
                {start ? (
                  <>
                    <span className="text-ink-2">
                      {dayLabel(start)} → {end ? dayLabel(end) : hover && active === "end" && fromKey(hover) ? dayLabel(fromKey(hover)!) : "选择结束日期"}
                    </span>
                    {count && <span className="text-pine">· 共 {count} 天</span>}
                  </>
                ) : (
                  <span>先选开始日期，再选结束日期</span>
                )}
              </Status>
            </div>
          </div>
        </div>
      </PickerPanel>
    </>
  );
}
