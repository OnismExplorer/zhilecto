import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { Spinner } from "./spinner";

/**
 * Colour follows what the button does:
 * - primary: the step that submits or confirms (the theme's pine);
 * - destructive: the step that commits a dangerous action — the red button in a confirmation;
 * - danger: a button that starts a dangerous action (delete, revoke, disable…) on a page;
 * - danger-ghost: the same, as a quiet row action;
 * - secondary / ghost / soft: everything else.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-ghost" | "destructive" | "soft";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "zl-press zl-lift relative select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium tracking-[0.01em] [--press-shadow:240ms] [--press-tint:200ms] disabled:pointer-events-none disabled:opacity-50";

// Primary: deep pine lit from above (a warm highlight on the top rim, a lighter crown) that
// glows softly into the page instead of casting a hard shadow (at night the pine is pale, so the
// glow drops to a faint halo: --glow-primary). Secondary: a white tile on a
// hairline that lifts into a faint glow. Ghost and soft wash with the ink. Destructive is the
// primary's build in the warning red; danger and danger-ghost keep the red to the text and edge.
const variants: Record<ButtonVariant, string> = {
  primary:
    "zl-sheen border border-[color-mix(in_oklab,var(--pine)_76%,black)] bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_84%,white)] to-pine to-70% text-on-pine shadow-[inset_0_1px_0_rgb(255_248_226/0.22),var(--glow-primary)] hover:from-[color-mix(in_oklab,var(--pine)_76%,white)] hover:shadow-[inset_0_1px_0_rgb(255_248_226/0.28),var(--glow-primary-hover)]",
  secondary:
    "border border-line-strong bg-surface text-ink shadow-[inset_0_1px_0_var(--edge-light),0_1px_2px_rgb(var(--shade)/0.05)] hover:border-[color-mix(in_oklab,var(--ink)_20%,var(--line-strong))] hover:shadow-[inset_0_1px_0_var(--edge-light),0_1px_2px_rgb(var(--shade)/0.04),0_10px_22px_-12px_rgb(var(--shade)/0.24)]",
  ghost: "text-ink-2 hover:bg-wash-2 hover:text-ink",
  destructive:
    "zl-sheen border border-[color-mix(in_oklab,var(--again)_80%,black)] bg-gradient-to-b from-[color-mix(in_oklab,var(--again)_86%,white)] to-again to-70% text-on-again shadow-[inset_0_1px_0_rgb(255_240_232/0.22),var(--glow-danger)] hover:from-[color-mix(in_oklab,var(--again)_78%,white)] hover:shadow-[inset_0_1px_0_rgb(255_240_232/0.28),var(--glow-danger-hover)]",
  "danger-ghost": "text-again hover:bg-again-soft",
  danger: "border border-again/25 bg-surface text-again shadow-[0_1px_2px_rgb(var(--shade)/0.05)] hover:border-again/45 hover:bg-again-soft",
  soft: "border border-pine/10 bg-pine-soft text-pine hover:border-pine/20 hover:bg-[color-mix(in_oklab,var(--pine-soft)_80%,var(--pine)_6%)]",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-9 px-3.5 text-sm",
  md: "h-11 px-[18px] text-body",
  lg: "h-13 px-6 text-base",
};

// A caller's display utility (e.g. "hidden sm:inline-flex") must win over the default.
const ownDisplay = /(^|\s)(hidden|flex|grid|block|inline-block)(\s|$)/;

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string) {
  return clsx(base, !ownDisplay.test(className ?? "") && "inline-flex", variants[variant], sizes[size], className);
}

type Props = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

export function Button({ variant = "secondary", size = "md", loading, className, children, disabled, ...rest }: Props) {
  return (
    <button
      type="button"
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
