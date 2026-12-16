import { afterEach, describe, expect, it } from "vitest";
import { contentSecurityPolicy, cspHeaderName, cspMode } from "@/lib/security-headers";

afterEach(() => {
  delete process.env.CSP_MODE;
});

describe("content security policy", () => {
  it("allows scripts only by nonce (and what they load), nothing framed or embedded", () => {
    const p = contentSecurityPolicy("abc123")!;
    expect(p).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(p).not.toContain("unsafe-eval");
    for (const d of ["object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'", "worker-src 'self' blob:", "report-uri /api/csp-report"]) {
      expect(p).toContain(d);
    }
    expect(p).not.toContain("upgrade-insecure-requests");
  });

  it("adds eval for development and upgrades requests over HTTPS", () => {
    expect(contentSecurityPolicy("n", { dev: true })).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("n", { https: true })).toMatch(/upgrade-insecure-requests$/);
  });

  it("can report only, or be turned off", () => {
    expect(cspMode()).toBe("enforce");
    expect(cspHeaderName()).toBe("Content-Security-Policy");
    process.env.CSP_MODE = "report-only";
    expect(cspHeaderName()).toBe("Content-Security-Policy-Report-Only");
    process.env.CSP_MODE = "off";
    expect(cspHeaderName()).toBeNull();
    expect(contentSecurityPolicy("n")).toBeNull();
    process.env.CSP_MODE = "nonsense";
    expect(cspMode()).toBe("enforce");
  });
});
