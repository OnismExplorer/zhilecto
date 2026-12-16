import type { ActionResult } from "./result";

/** Shared by web actions and background services without loading Next.js request APIs. */
export class ActionFailure extends Error {
  constructor(
    public code: Exclude<ActionResult<never>, { ok: true }>["code"],
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}
