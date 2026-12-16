import { clsx } from "clsx";
import { Calendar, ClipboardCheck, Flame, Library, Lock, Mic, Mountain, Network, Send, Share2, Sprout, Sun, Swords, Trophy } from "lucide-react";
import type { Achievement, AchievementIcon } from "../catalog";

const ICON: Record<AchievementIcon, typeof Sprout> = {
  sprout: Sprout,
  swords: Swords,
  mountain: Mountain,
  flame: Flame,
  calendar: Calendar,
  sun: Sun,
  library: Library,
  network: Network,
  clipboard: ClipboardCheck,
  trophy: Trophy,
  mic: Mic,
  send: Send,
  share: Share2,
};

// Tiers are told apart by their ring and by name (铜 / 银 / 金), never by colour alone.
const TIER = {
  bronze: { ring: "color-mix(in oklab, var(--hard) 70%, var(--sun))", fill: "color-mix(in oklab, var(--hard) 14%, var(--surface))", name: "铜" },
  silver: { ring: "color-mix(in oklab, var(--ink-3) 70%, var(--sky))", fill: "color-mix(in oklab, var(--sky) 12%, var(--surface))", name: "银" },
  gold: { ring: "var(--sun)", fill: "color-mix(in oklab, var(--sun) 18%, var(--surface))", name: "金" },
};

/** A medal: lit when unlocked, greyed with a lock and its progress otherwise. */
export function AchievementMedal({ a, unlocked, size = "md" }: { a: Achievement; unlocked: boolean; size?: "sm" | "md" }) {
  const Icon = ICON[a.icon];
  const t = TIER[a.tier];
  return (
    <span
      className={clsx("relative flex shrink-0 items-center justify-center rounded-full", size === "sm" ? "size-10" : "size-14", !unlocked && "opacity-60 grayscale")}
      style={{ background: unlocked ? t.fill : "var(--paper-2)", boxShadow: `inset 0 0 0 2px ${unlocked ? t.ring : "var(--line-strong)"}, 0 0 0 3px var(--surface)` }}
      aria-hidden="true"
    >
      <Icon className={size === "sm" ? "size-4" : "size-6"} style={{ color: unlocked ? t.ring : "var(--ink-3)" }} />
      {!unlocked && (
        <span className="absolute -right-0.5 -bottom-0.5 flex size-5 items-center justify-center rounded-full bg-surface shadow-[0_0_0_1px_var(--line)]">
          <Lock className="size-3 text-ink-3" />
        </span>
      )}
    </span>
  );
}

export const tierName = (a: Achievement) => TIER[a.tier].name;
