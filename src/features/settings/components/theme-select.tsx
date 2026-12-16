"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/ui/choice";
import { revealTheme } from "@/lib/motion/theme-reveal";
import { applyTheme, THEME_EVENT, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

/** Appearance is a per-device preference (cookie), not synced to the account. */
export function ThemeSelect({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const origin = useRef<{ x: number; y: number } | null>(null);
  // Changed elsewhere on this page (the tool dock): show it.
  useEffect(() => {
    const on = (e: Event) => setTheme((e as CustomEvent<Theme>).detail);
    window.addEventListener(THEME_EVENT, on);
    return () => window.removeEventListener(THEME_EVENT, on);
  }, []);
  function choose(t: Theme) {
    setTheme(t);
    revealTheme(() => applyTheme(t), origin.current);
  }
  return (
    <div
      onPointerDown={(e) => {
        origin.current = { x: e.clientX, y: e.clientY };
      }}
      onKeyDown={() => {
        origin.current = null;
      }}
    >
      <Segmented
        aria-label="外观"
        size="md"
        grid="grid-cols-3"
        value={theme}
        onChange={choose}
        options={OPTIONS.map(({ value, label, icon: Icon }) => ({ value, label, icon: <Icon aria-hidden="true" /> }))}
      />
    </div>
  );
}
