"use client";

import { clsx } from "clsx";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { AuthScene } from "./auth-scene";

export type AuthMode = "login" | "register";

/** Must match --auth-dur in src/styles/auth.css. */
const TRAVEL_MS = 1100;
/** Phones: the old pane leaves before the new one comes in. */
const SWAP_MS = 190;

type Stage = { go: (href: string) => void; carried: () => string };
const StageContext = createContext<Stage | null>(null);

/**
 * Sign in and sign up on one stage. On wide screens the painting and the form trade sides: the
 * painting sweeps across (sunrise ⇄ night sky) while the form passes beneath it the other way and
 * comes out on the far side as the other form. On phones the form slides over to the other one.
 * /login and /register both render this; switching only pushes the other address (no request),
 * so Back and Forward play the same move, and a reload lands on the right side.
 */
export function AuthStage({ login, register, signupOpen }: { login: ReactNode; register: ReactNode; signupOpen: boolean }) {
  const pathname = usePathname();
  const routed: AuthMode = pathname === "/register" ? "register" : "login";
  // The side asked for: set at once on a click (the router catches up with the pushed address a
  // moment later), and from the address on Back and Forward.
  const [mode, setMode] = useState(routed);
  const [prevRouted, setPrevRouted] = useState(routed);
  if (routed !== prevRouted) {
    setPrevRouted(routed);
    setMode(routed);
  }
  // Which pane is on stage: it changes halfway through the move, while the painting covers it.
  const [shown, setShown] = useState(mode);
  // The side the stage last came to rest on (the painting casts its shadow while it travels).
  const [settled, setSettled] = useState(mode);
  const [moved, setMoved] = useState(false);
  const [prevMode, setPrevMode] = useState(mode);
  if (mode !== prevMode) {
    setPrevMode(mode);
    setMoved(true);
  }
  const wide = useMedia("(min-width: 64rem)");
  const root = useRef<HTMLDivElement>(null);
  const email = useRef("");

  useEffect(() => {
    document.title = mode === "register" ? "注册 · 知拾" : "登录 · 知拾";
  }, [mode]);
  useEffect(() => {
    if (mode === shown) return;
    const t = setTimeout(
      () => {
        // Carry the email over, so switching sides does not lose what was typed.
        const typed = root.current?.querySelector<HTMLInputElement>(".zl-auth-pane input[type=email]")?.value;
        if (typed) email.current = typed;
        setShown(mode);
      },
      prefersReducedMotion() ? 0 : wide ? TRAVEL_MS / 2 : SWAP_MS,
    );
    return () => clearTimeout(t);
  }, [mode, shown, wide]);
  useEffect(() => {
    if (mode === settled) return;
    const t = setTimeout(() => setSettled(mode), prefersReducedMotion() ? 0 : TRAVEL_MS);
    return () => clearTimeout(t);
  }, [mode, settled]);
  const leaving = !wide && mode !== shown;
  const moving = wide && mode !== settled;

  const stage: Stage = {
    go: (href) => {
      setMode(new URL(href, window.location.href).pathname === "/register" ? "register" : "login");
      window.history.pushState(null, "", href);
    },
    carried: () => email.current,
  };
  const night = mode === "register";

  return (
    <StageContext value={stage}>
      <main
        ref={root}
        className="zl-auth"
        data-mode={mode}
        data-moved={moved || undefined}
        data-moving={moving || undefined}
        data-leaving={leaving || undefined}
        style={{ "--dir": mode === "register" ? 1 : -1 } as CSSProperties}
      >
        <section className="zl-auth-art">
          <div className="zl-auth-art-inner">
            <AuthScene night={night} />
            <div className="relative flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-white/95 p-1.5 shadow-sm">
                <Image src="/brand/zhilecto-mark.png" alt="" width={32} height={25} priority />
              </span>
              <span className="text-lg font-semibold tracking-wide">知拾</span>
              <span className="text-sm text-white/70">Zhilecto</span>
            </div>
            <div className="zl-auth-copy relative isolate max-w-md">
              <Copy active={!night} lines={["拾起点滴，", "积累成知。"]} body={["整理自己的题库与知识笔记，在碎片时间里完成一次短练习。", "尝试回答、查看要点、诚实自评，剩下的交给复习安排。"]} />
              <Copy
                active={night}
                lines={["点滴微光，", "连成星图。"]}
                body={
                  signupOpen
                    ? ["一个邮箱就能开始。每一道题、每一条笔记，", "都会在复习里被再次点亮。"]
                    : ["此站点为私人部署，账号由管理员统一创建。", "已有账号请返回登录。"]
                }
              />
            </div>
            <div className="zl-auth-chips relative">
              <Chips
                active={!night}
                items={[
                  ["3 分钟", "通勤间隙即可开始"],
                  ["自己维护", "题目与知识归你所有"],
                  ["不丢进度", "中断后从上次继续"],
                ]}
              />
              <Chips
                active={night && signupOpen}
                items={[
                  ["一个邮箱", "即可创建账号"],
                  ["归你所有", "题目与笔记自己维护"],
                  ["随时导出", "完整备份，不被锁定"],
                ]}
              />
            </div>
          </div>
        </section>

        <section className="zl-auth-form">
          <div className="zl-auth-form-inner">
            <div className="w-full max-w-[380px]">
              <Image src="/brand/zhilecto-logo.png" alt="知拾" width={96} height={118} priority className="mx-auto mb-6 h-auto w-[76px] lg:hidden" />
              <div key={shown} className="zl-auth-pane">
                {shown === "register" ? register : login}
              </div>
            </div>
          </div>
        </section>
      </main>
    </StageContext>
  );
}

/** A headline whose characters come in one after another (and blow away when it is not shown). */
function Copy({ active, lines, body }: { active: boolean; lines: string[]; body: string[] }) {
  let c = 0;
  return (
    <div data-active={active} aria-hidden={!active} className="zl-auth-copy-item">
      <p className="text-numeral font-semibold leading-[1.2] tracking-tight [text-shadow:0_2px_18px_rgb(6_24_22/0.4)]">
        <span className="sr-only">{lines.join("")}</span>
        {lines.map((line, li) => (
          <span key={li} className="block" aria-hidden="true">
            {[...line].map((ch, i) => (
              <span key={i} className="zl-auth-char" style={{ "--c": c++ } as CSSProperties}>
                {ch}
              </span>
            ))}
          </span>
        ))}
      </p>
      <p className="zl-auth-body mt-6 text-body leading-relaxed text-white/90 [text-shadow:0_1px_10px_rgb(6_24_22/0.5)]">
        {body.map((b, i) => (
          <span key={i} className="block">
            {b}
          </span>
        ))}
      </p>
    </div>
  );
}

function Chips({ active, items }: { active: boolean; items: [string, string][] }) {
  return (
    <ul data-active={active} aria-hidden={!active} className="zl-auth-chip-set grid grid-cols-3 gap-4 text-sm text-white/85">
      {items.map(([head, body], i) => (
        <li key={head} className="zl-auth-chip rounded-xl border border-white/12 px-4 py-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]" style={{ "--c": i } as CSSProperties}>
          <div className="mb-1 font-medium text-white">{head}</div>
          {body}
        </li>
      ))}
    </ul>
  );
}

/**
 * A link to the other side of the stage. Without JavaScript (or with a modifier key) it is a
 * plain link to the other page.
 */
export function SwitchLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const stage = useContext(StageContext);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!stage || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    stage.go(href);
  };
  return (
    <a href={href} onClick={onClick} className={clsx(className)}>
      {children}
    </a>
  );
}

/** The email typed on the other side, if any (read when a form mounts). */
export function useCarriedEmail() {
  const stage = useContext(StageContext);
  const [value] = useState(() => stage?.carried() ?? "");
  return value;
}

function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
