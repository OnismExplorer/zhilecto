import { LIMITS } from "@/lib/validation/limits";
import { z } from "zod";
import type { KnowledgeFilters } from "./service";

const schema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  topic: z.union([z.uuid(), z.literal("none")]).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  status: z.enum(["active", "archived"]).default("active").catch("active"),
  starred: z.literal("1").optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
  size: z.coerce.number().int().refine((n) => LIMITS.pageSizes.includes(n)).default(LIMITS.pageSize).catch(LIMITS.pageSize),
});

export function parseKnowledgeFilters(params: Record<string, string | string[] | undefined>): KnowledgeFilters {
  const flat = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v === "" ? undefined : v]));
  return schema.parse(flat);
}

export function knowledgeFilterQuery(f: Partial<KnowledgeFilters>) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.topic) p.set("topic", f.topic);
  if (f.tag) p.set("tag", f.tag);
  if (f.status && f.status !== "active") p.set("status", f.status);
  if (f.starred) p.set("starred", "1");
  if (f.page && f.page > 1) p.set("page", String(f.page));
  if (f.size && f.size !== LIMITS.pageSize) p.set("size", String(f.size));
  const s = p.toString();
  return s ? `?${s}` : "";
}
