import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

/** The commit this build was made from (后台 → 系统状态): APP_COMMIT, or git's answer. */
function buildCommit() {
  if (process.env.APP_COMMIT) return process.env.APP_COMMIT.slice(0, 12);
  try {
    return execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

/** Content hash of the code runners: part of their address, so a new version is a new file to browsers. */
function runnersHash() {
  const dir = join(process.cwd(), "public/runners");
  const hash = createHash("sha256");
  for (const file of readdirSync(dir).sort()) hash.update(readFileSync(join(dir, file)));
  return hash.digest("hex").slice(0, 12);
}

/**
 * The code runners evaluate code that others may have written (a shared question's checker or
 * reference solution), so each is served with a policy of its own: the JavaScript one may load
 * nothing at all; Python and the databases only their runtime from this site.
 */
const RUNNER_POLICY = {
  js: "default-src 'none'; script-src 'unsafe-eval'",
  runtime: "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'",
};
const runnerCache = process.env.NODE_ENV === "production" ? [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] : [];

const nextConfig: NextConfig = {
  env: { ZL_BUILD_COMMIT: buildCommit(), ZL_RUNNERS: runnersHash() },
  // Every page is private and per-user, so pages render dynamically per request and
  // nothing user-specific enters a shared cache (GOAL §10.2).
  cacheComponents: false,
  poweredByHeader: false,
  serverExternalPackages: ["postgres", "mysql2", "fflate"],
  experimental: {
    // Next nudges coding agents about security releases only (set by `next upgrade --agent=security`).
    agentUpgrade: "security",
    serverActions: {
      // CSV imports are limited to 5 MB, Excel workbooks to 10 MB; leave headroom for encoding.
      bodySizeLimit: "16mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      // The service worker must be revalidated on every check so updates reach devices.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/runners/js-runner.js", headers: [{ key: "Content-Security-Policy", value: RUNNER_POLICY.js }] },
      { source: "/runners/:file(py-runner.js|sql-runner.js|pg-runner.js)", headers: [{ key: "Content-Security-Policy", value: RUNNER_POLICY.runtime }] },
      // Only an address with the content hash may be kept for good.
      ...(runnerCache.length ? [{ source: "/runners/:file", has: [{ type: "query" as const, key: "v" }], headers: runnerCache }] : []),
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Microphone: mock-interview voice answers (same origin only).
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
