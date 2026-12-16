import { recordError } from "@/lib/error-log";

/**
 * Where browsers report Content Security Policy violations (report-uri in src/proxy.ts). Anyone
 * can post here, so a report is treated as a hint, not a fact: bodies are capped, only the fields
 * worth reading are kept, query strings and fragments are dropped from addresses (a reset link's
 * token must not land in a log), and the log takes at most 60 a minute per process.
 */
const MAX_BYTES = 16 * 1024;

type Report = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** An address without its query and fragment; keywords such as "inline" or "eval" stay as they are. */
function bare(uri: string) {
  try {
    const u = new URL(uri);
    return `${u.origin === "null" ? u.protocol : u.origin}${u.pathname}`;
  } catch {
    return uri.split(/[?#]/)[0];
  }
}

function reportsOf(body: unknown): Report[] {
  // report-uri: {"csp-report": {...}}; Reporting API: [{type: "csp-violation", body: {...}}].
  if (Array.isArray(body)) return body.filter((r) => r?.type === "csp-violation" && r.body).map((r) => r.body as Report);
  if (body && typeof body === "object" && "csp-report" in body) return [(body as { "csp-report": Report })["csp-report"]];
  return [];
}

export async function POST(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!/application\/(csp-report|reports\+json|json)/.test(type)) return new Response(null, { status: 415 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return new Response(null, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  for (const r of reportsOf(body).slice(0, 5)) {
    const directive = str(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"]);
    const blocked = bare(str(r["blocked-uri"] ?? r.blockedURL)) || "inline";
    const page = bare(str(r["document-uri"] ?? r.documentURL));
    const source = str(r["source-file"] ?? r.sourceFile);
    const detail = {
      directive,
      blocked,
      disposition: str(r.disposition) || undefined,
      source: source ? `${bare(source)}:${str(r["line-number"] ?? r.lineNumber)}:${str(r["column-number"] ?? r.columnNumber)}` : undefined,
      sample: str(r["script-sample"] ?? r.sample).slice(0, 200) || undefined,
      userAgent: request.headers.get("user-agent")?.slice(0, 300) ?? undefined,
    };
    await recordError({
      kind: "csp",
      message: `${directive || "CSP"} 拦截了 ${blocked}`,
      detail: JSON.stringify(detail, null, 2),
      path: page ? (() => { try { return new URL(page).pathname; } catch { return page; } })() : null,
      route: directive || null,
    });
  }
  return new Response(null, { status: 204 });
}
