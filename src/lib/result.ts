/** Result shape shared by server actions and the client components that call them. */
export type ActionResult<T = void> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: "UNAUTHENTICATED" | "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "NOT_FOUND" | "LIMIT" | "MAINTENANCE" | "ERROR";
      message: string;
      fieldErrors?: Record<string, string>;
      [extra: string]: unknown;
    };

export const NETWORK_ERROR_MESSAGE = "网络连接失败，内容尚未保存。请检查网络后重试。";

/** Calls a server action, turning thrown network failures into a typed error result. */
export async function callAction<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch {
    return { ok: false, code: "ERROR", message: NETWORK_ERROR_MESSAGE };
  }
}
