import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const command = process.argv[2];
if (command !== "dev" && command !== "start") throw new Error("Expected dev or start");

// Next resolves its listening port before loading .env files. Load them first,
// using Next's precedence, with existing shell variables taking priority.
process.env.NODE_ENV ??= command === "dev" ? "development" : "production";
require("@next/env").loadEnvConfig(process.cwd(), command === "dev");
const port = process.env.PORT?.trim() || "3000";
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}
process.env.PORT = port;

// Keep one process so exit codes, signals and Next CLI options are preserved.
require("next/dist/bin/next");
