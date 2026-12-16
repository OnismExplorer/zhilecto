"use client";

import { useEffect, useSyncExternalStore } from "react";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";

/*
 * When the root layout itself fails. It replaces the whole document, so the app's styles and fonts
 * are not loaded: this page carries its own, in the app's paper colours, following the theme chosen
 * on this device (the cookie) or the system.
 */
const CSS = `
:root { color-scheme: light; --paper: #f6f5ef; --ink: #15201b; --ink-3: #5f6862; --brand: #0d5240; --on-brand: #fff; }
:root[data-theme="dark"] { color-scheme: dark; --paper: #0e1311; --ink: #e6ebe7; --ink-3: #8e9a93; --brand: #7fcca3; --on-brand: #0e1311; }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { color-scheme: dark; --paper: #0e1311; --ink: #e6ebe7; --ink-3: #8e9a93; --brand: #7fcca3; --on-brand: #0e1311; }
}
body { margin: 0; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 24px;
  box-sizing: border-box; background: var(--paper); color: var(--ink); text-align: center;
  font: 15px/1.6 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
h1 { font-size: 20px; margin: 0 0 8px; }
p { margin: 0; color: var(--ink-3); font-size: 14px; max-width: 22rem; }
.actions { margin-top: 24px; display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
button, a { min-height: 44px; padding: 0 18px; border-radius: 12px; font: inherit; font-weight: 600; cursor: pointer;
  display: inline-flex; align-items: center; text-decoration: none; }
button { border: 0; background: var(--brand); color: var(--on-brand); }
a { border: 1px solid color-mix(in oklab, var(--ink) 18%, transparent); color: var(--ink); }
code { display: block; margin-top: 24px; font-size: 12px; color: var(--ink-3); }
`;

function chosenTheme() {
  const cookie = document.cookie.split("; ").find((c) => c.startsWith(THEME_COOKIE + "="));
  const theme = parseTheme(cookie?.slice(THEME_COOKIE.length + 1));
  return theme === "system" ? undefined : theme;
}

const noChanges = () => () => {};

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const theme = useSyncExternalStore(noChanges, chosenTheme, () => undefined);
  useEffect(() => console.error(error), [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <html lang="zh-CN" data-theme={theme}>
      <head>
        <title>出错了 · 知拾</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>{CSS}</style>
      </head>
      <body>
        <main role="alert">
          <h1>知拾暂时打不开</h1>
          <p>可能是网络中断或服务器暂时不可用。已保存的数据不会丢失，稍后重试即可。</p>
          <div className="actions">
            <button type="button" onClick={() => retry()}>
              重试
            </button>
            <a href="/today">回到今日</a>
          </div>
          {digest && <code>错误编号 {digest}</code>}
        </main>
      </body>
    </html>
  );
}
