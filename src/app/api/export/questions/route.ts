import { withUser } from "@/lib/db";
import { attachmentName, jsonError, PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { CSV_COLUMNS, toCsv } from "@/features/import-export/csv";
import { writeXlsx } from "@/features/import-export/xlsx";
import { typeDataToCells } from "@/features/import-export/type-cells";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";

/**
 * Readable question export using the import template columns (+ pitfalls / personal answer),
 * as CSV (default) or Excel (`?format=xlsx`). Both re-import with the question importer.
 */
export async function GET(request: Request) {
  const format = new URL(request.url).searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const rows = await withUser(user.id, (tx) => tx<(Record<string, string | null> & { type: QuestionType; options: ChoiceOption[] | null; answerKey: AnswerKey | null })[]>`
    SELECT q.type, q.options, q.answer_key, q.external_id, q.prompt, q.key_points_md, q.answer_md, COALESCE(t.name, '') AS topic,
      COALESCE((SELECT string_agg(tg.name, '|' ORDER BY lower(tg.name)) FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id
        WHERE qt.question_id = q.id), '') AS tags,
      q.difficulty, q.source_url, q.source_note, q.pitfalls_md, q.personal_answer_md,
      CASE WHEN q.archived_at IS NULL THEN '' ELSE 'archived' END AS status
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND q.deleted_at IS NULL
    ORDER BY q.created_at, q.id`);
  const header = [...CSV_COLUMNS, "pitfalls_md", "personal_answer_md", "status"];
  const camel = (c: string) => c.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
  const cells = rows.map((r) => {
    const typeCells = typeDataToCells(r.type, r.options, r.answerKey);
    return header.map((h) => (h in typeCells ? typeCells[h] : ((r[camel(h)] as string | null) ?? "")));
  });
  if (format === "xlsx") {
    return new Response(new Blob([writeXlsx("题库", header, cells) as BlobPart]), {
      headers: {
        ...PRIVATE_HEADERS,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": attachmentName("zhilecto-questions", "xlsx"),
      },
    });
  }
  const body = toCsv(header, cells);
  return new Response(body, {
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": attachmentName("zhilecto-questions", "csv"),
    },
  });
}
