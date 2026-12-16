import { system } from "@/lib/db";

/**
 * Liveness and readiness for load balancers and Docker's HEALTHCHECK: 200 when the app answers
 * and its database connection works, 503 otherwise. Says nothing more (no versions, no errors).
 */
const TIMEOUT_MS = 3000;

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await Promise.race([
      system()`SELECT 1 AS ok`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("database check timed out")), TIMEOUT_MS).unref?.()),
    ]);
    return Response.json({ status: "ok" }, { headers });
  } catch (err) {
    console.error("health check failed", err);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
