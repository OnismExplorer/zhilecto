/** Only same-origin relative paths; never protocol-relative or absolute URLs. */
export function safeNext(next: string | undefined, fallback = "/today") {
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) return next;
  return fallback;
}
