/**
 * Content Security Policy for pages (applied in src/proxy.ts, so this module must not import
 * server-only code). Scripts run only with the request's nonce or when such a script loads them
 * ('strict-dynamic': Next.js chunks, the WeChat JS-SDK); no plugins, no <base>, no framing, and
 * forms post only to this site. Workers start only from this site (the code runners and the
 * graph layout); their own scripts are static files outside the policy.
 *
 * Styles allow inline attributes: components position and colour things through style props
 * (CSS variables), which a nonce cannot cover. Images may come from any HTTPS address because
 * notes may show images linked from elsewhere (until they are copied into attachments).
 *
 * CSP_MODE=enforce (default) | report-only | off. Violations are reported to /api/csp-report
 * and appear in 管理后台 → 错误日志.
 */
export type CspMode = "enforce" | "report-only" | "off";

export function cspMode(): CspMode {
  const v = process.env.CSP_MODE?.trim().toLowerCase();
  return v === "report-only" || v === "off" ? v : "enforce";
}

export function cspHeaderName() {
  const mode = cspMode();
  return mode === "off" ? null : mode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}

export function contentSecurityPolicy(nonce: string, { dev = false, https = false }: { dev?: boolean; https?: boolean } = {}) {
  if (cspMode() === "off") return null;
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'self' and the SDK host are fallbacks for browsers without 'strict-dynamic' (which ignore them otherwise).
    // Development: React rebuilds server error stacks with eval.
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "https://res.wx.qq.com", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:"],
    "connect-src": ["'self'", ...(dev ? ["ws:"] : [])],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "report-uri": ["/api/csp-report"],
  };
  const policy = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (https) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

/** Half a year; subdomains are left to their own servers. */
export const strictTransport = () => "max-age=15552000";
