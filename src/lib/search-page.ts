import type { Fragment, Tx } from "@/lib/db/sql";

/**
 * 一次扫描计算字段命中，计数和分页复用物化结果。
 * 搜索模式由全量命中决定，LEFT JOIN 保证空页也返回总数；前缀字段只在 SQL 内使用。
 */
export async function searchPage<T extends { id: string }>(tx: Tx, input: {
  terms: string[];
  fields: readonly (readonly [string, number])[];
  select: Fragment;
  from: Fragment;
  where: Fragment;
  order: Fragment;
  page: number;
  pageSize: number;
  bonus?: Fragment;
}) {
  const scores = input.terms.map((term, i) => tx`${tx.join(input.fields.map(([column, weight]) =>
    tx`(CASE WHEN ${tx.contains(column, term)} THEN ${weight} ELSE 0 END)`), " + ")} AS ${tx.ident(`search_hit_${i}`)}`);
  const hits = input.terms.map((_, i) => tx`h.${tx.ident(`search_hit_${i}`)} > 0`);
  const all = tx.join(hits, " AND ");
  const any = tx.join(hits, " OR ");
  const sum = tx.join(input.terms.map((_, i) => tx`h.${tx.ident(`search_hit_${i}`)}`), " + ");
  if (tx.dialect === "mysql") {
    // 5.7 has neither Common Table Expressions nor window functions. Reuse the
    // same scored relation for the exact/partial decision and the ordered page.
    const candidates = tx`
      SELECT ${input.select}, (${input.bonus ?? tx`0`}) AS search_bonus, ${tx.join(scores, ", ")}
      FROM ${input.from} WHERE ${input.where}`;
    const [stats] = await tx<{ exactCount: number; anyCount: number }[]>`
      SELECT count(CASE WHEN ${all} THEN 1 END) AS exact_count,
        count(CASE WHEN ${any} THEN 1 END) AS any_count
      FROM (${candidates}) h`;
    const total = stats.exactCount || stats.anyCount;
    const partial = stats.exactCount === 0 && stats.anyCount > 0;
    const offset = (input.page - 1) * input.pageSize;
    if (offset >= total) return { items: [] as T[], total, partial };
    const rows = await tx<T[]>`
      SELECT h.*, (${sum} + h.search_bonus) AS search_score FROM (${candidates}) h
      WHERE ${partial ? any : all}
      ORDER BY ${input.order} LIMIT ${input.pageSize} OFFSET ${offset}`;
    const items = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith("search"))) as T);
    return { items, total, partial };
  }
  const rows = await tx<(T & { searchTotal: number; searchPartial: boolean | number })[]>`
    WITH hits AS MATERIALIZED (
      SELECT ${input.select}, (${input.bonus ?? tx`0`}) AS search_bonus, ${tx.join(scores, ", ")}
      FROM ${input.from} WHERE ${input.where}
    ), stats AS (
      SELECT count(*) FILTER (WHERE ${all}) AS exact_count,
        count(*) FILTER (WHERE ${any}) AS any_count FROM hits h
    ), scored AS (
      SELECT h.*, (${sum} + h.search_bonus) AS search_score FROM hits h
    ), page AS (
      SELECT h.*, row_number() OVER (ORDER BY ${input.order}) AS search_position FROM scored h CROSS JOIN stats s
      WHERE (${any}) AND (s.exact_count = 0 OR (${all}))
      ORDER BY ${input.order} LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}
    )
    SELECT p.*, CASE WHEN s.exact_count > 0 THEN s.exact_count ELSE s.any_count END AS search_total,
      (s.exact_count = 0 AND s.any_count > 0) AS search_partial
    FROM stats s LEFT JOIN page p ON true
    ORDER BY p.search_position`;
  return {
    items: rows.filter((r) => r.id != null).map((r) => Object.fromEntries(Object.entries(r).filter(([key]) => !key.startsWith("search"))) as T),
    total: rows[0]?.searchTotal ?? 0,
    partial: Boolean(rows[0]?.searchPartial),
  };
}
