import { readFile } from "node:fs/promises";
import { z } from "zod";
import { catalogSchema, JudgeFailure } from "./contracts";
import { createRunner } from "./runner";
import { createJudgeServer } from "./server";
import { checkDocker, createDockerRunner, defaultContainers } from "./docker-runner";

async function main() {
  const local = process.argv.includes("--local");
  const config = z.object({
    JUDGE_SERVICE_TOKEN: z.string().min(32),
    JUDGE_CATALOG_PATH: z.string().min(1).optional(),
    JUDGE0_URL: z.url().optional(),
    JUDGE0_TOKEN: z.string().optional(),
    JUDGE_HOST: z.string().default("127.0.0.1"),
    JUDGE_PORT: z.coerce.number().int().min(1).max(65535).default(local ? 4011 : 4010),
    JUDGE_MAX_CONCURRENT: z.coerce.number().int().min(1).max(16).default(2),
    JUDGE_LOCAL_CONTAINERS: z.coerce.number().int().min(1).max(64).default(defaultContainers()),
    JUDGE_LOCAL_IMAGE: z.string().default("zhilecto-judge-local:1"),
    JUDGE_ALLOW_INLINE_TASKS: z.enum(["true", "false"]).default("false"),
  }).parse(process.env);
  if (!config.JUDGE_CATALOG_PATH && config.JUDGE_ALLOW_INLINE_TASKS !== "true") throw new Error("A catalog or website task support is required");
  const bytes = config.JUDGE_CATALOG_PATH ? await readFile(config.JUDGE_CATALOG_PATH) : Buffer.from("{}");
  if (bytes.length > 10_000_000) throw new Error("Catalog exceeds 10 MB");
  const catalog = catalogSchema.parse(JSON.parse(bytes.toString("utf8")));
  if (local && !["127.0.0.1", "::1", "localhost"].includes(config.JUDGE_HOST)) throw new Error("Local service must listen on loopback");
  if (!local && !config.JUDGE0_URL) throw new Error("JUDGE0_URL is required for remote execution");
  const run = local ? createDockerRunner({ image: config.JUDGE_LOCAL_IMAGE, containers: config.JUDGE_LOCAL_CONTAINERS }) : createRunner({ url: config.JUDGE0_URL!, token: config.JUDGE0_TOKEN });
  if (local) await checkDocker(config.JUDGE_LOCAL_IMAGE);
  const server = createJudgeServer({ token: config.JUDGE_SERVICE_TOKEN, catalog, run, execute: run.execute, maxConcurrent: config.JUDGE_MAX_CONCURRENT, socketTimeoutMs: local ? 180_000 : 75_000, allowInlineTasks: config.JUDGE_ALLOW_INLINE_TASKS === "true" });
  server.listen(config.JUDGE_PORT, config.JUDGE_HOST, () => console.log(`${local ? "Local Docker judge" : "Judge0 gateway"} listening on ${config.JUDGE_HOST}:${config.JUDGE_PORT}`));
  const stop = () => { server.close(); server.closeIdleConnections(); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main().catch((error: unknown) => {
  // Configuration values may include secrets; never dump the parsed object or backend errors.
  console.error(error instanceof z.ZodError ? "Invalid judge configuration or catalog" : error instanceof SyntaxError ? "Invalid catalog JSON" : error instanceof JudgeFailure ? error.message : "Judge startup failed; check configuration and catalog path");
  process.exitCode = 1;
});
