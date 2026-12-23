import { execFileSync } from "node:child_process";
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

const nextConfig: NextConfig = {
  env: { ZL_BUILD_COMMIT: buildCommit() },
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
