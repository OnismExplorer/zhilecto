import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const launcher = path.resolve("scripts/next-server.mjs");

function launch(command: "dev" | "start", files: Record<string, string> = {}, port?: string) {
  const cwd = mkdtempSync(path.join(tmpdir(), "zhilecto-ports-"));
  try {
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(cwd, name), content);
    const probe = path.join(cwd, "probe.cjs");
    writeFileSync(probe, 'process.on("exit", () => console.log("LISTEN_PORT=" + process.env.PORT));');
    const env = { ...process.env };
    env.NODE_ENV = command === "dev" ? "development" : "production";
    delete env.PORT;
    delete env.__NEXT_PROCESSED_ENV;
    if (port !== undefined) env.PORT = port;
    return spawnSync(process.execPath, ["--require", probe, launcher, command, "--help"], { cwd, env, encoding: "utf8", timeout: 10000 });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe("website port configuration before Next starts", () => {
  it.each(["dev", "start"] as const)("defaults %s to 3000 without env files", (command) => {
    const result = launch(command);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("LISTEN_PORT=3000");
  });

  it.each(["dev", "start"] as const)("loads mode-specific files for %s in Next's order", (command) => {
    const mode = command === "dev" ? "development" : "production";
    const files = { ".env": "PORT=3100", ".env.local": "PORT=3200", [`.env.${mode}.local`]: "PORT=3300" };
    const result = launch(command, files);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("LISTEN_PORT=3300");
    const shell = launch(command, files, "3400");
    expect(shell.status, shell.stderr).toBe(0);
    expect(shell.stdout).toContain("LISTEN_PORT=3400");
  });

  it("loads PORT directly from .env.local", () => {
    const result = launch("dev", { ".env.local": "PORT=3456" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("LISTEN_PORT=3456");
  });

  it.each(["0", "65536", "invalid"])("rejects invalid port %s before starting Next", (port) => {
    const result = launch("start", { ".env.local": `PORT=${port}` });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("PORT must be an integer between 1 and 65535");
  });
});
