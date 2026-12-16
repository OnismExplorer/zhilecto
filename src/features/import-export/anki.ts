import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { unzipSync } from "fflate";
import { validateQuestionRecords, type CsvParseResult } from "./csv";

/**
 * Anki decks (.apkg): a ZIP with the collection as a SQLite database (collection.anki21b
 * zstd-compressed, or the older collection.anki21 / .anki2). Each note becomes a question:
 * basic notes use their first / second field (or fields named Front / Back), cloze notes become
 * fill-in-the-blank questions. Deck names become topics; note tags stay tags. HTML is turned
 * into plain Markdown; media (images, audio) is not imported.
 */
export const ANKI_MAX_NOTES = 5000;
export const ANKI_MAX_BYTES = 10 * 1024 * 1024;

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

export function ankiHtmlToMarkdown(html: string): string {
  return html
    .replace(/\[sound:[^\]]*\]/g, "")
    .replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, "（图片：$1）")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<code>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) =>
      e.startsWith("#x") ? String.fromCodePoint(parseInt(e.slice(2), 16)) : e.startsWith("#") && e !== "#39" ? String.fromCodePoint(Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "{{c1::答案::提示}}" → prompt with ___ and the answers in order (one blank per deletion). */
export function clozeToBlank(text: string): { prompt: string; blanks: string[] } {
  const blanks: string[] = [];
  const prompt = text.replace(/\{\{c\d+::(.*?)(?:::(.*?))?\}\}/g, (_, ans: string, hint?: string) => {
    blanks.push(ans.trim());
    return hint ? `___（${hint.trim()}）` : "___";
  });
  return { prompt, blanks };
}

type Model = { name: string; cloze: boolean; fields: string[] };

function readCollection(file: string) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const models = new Map<string, Model>();
    const decks = new Map<string, string>();
    const hasTable = (t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (hasTable("notetypes") && hasTable("fields")) {
      // Schema 18 (Anki 2.1.50+): note types and fields are tables; cloze types have kind 1 in config.
      for (const r of db.prepare("SELECT id, name, config FROM notetypes").all() as { id: number | bigint; name: string; config: Uint8Array }[]) {
        const cloze = Buffer.from(r.config ?? []).includes(Buffer.from([0x08, 0x01]));
        models.set(String(r.id), { name: r.name, cloze, fields: [] });
      }
      for (const f of db.prepare("SELECT ntid, ord, name FROM fields ORDER BY ntid, ord").all() as { ntid: number | bigint; name: string }[]) {
        models.get(String(f.ntid))?.fields.push(f.name);
      }
      if (hasTable("decks")) for (const d of db.prepare("SELECT id, name FROM decks").all() as { id: number | bigint; name: string }[]) decks.set(String(d.id), d.name);
    }
    if (!models.size) {
      const col = db.prepare("SELECT models, decks FROM col").get() as { models: string; decks: string } | undefined;
      for (const [id, m] of Object.entries(JSON.parse(col?.models || "{}") as Record<string, { name: string; type: number; flds: { name: string }[] }>)) {
        models.set(id, { name: m.name, cloze: m.type === 1, fields: m.flds.map((f) => f.name) });
      }
      for (const [id, d] of Object.entries(JSON.parse(col?.decks || "{}") as Record<string, { name: string }>)) decks.set(id, d.name);
    }
    const notes = db
      .prepare("SELECT n.id, n.mid, n.flds, n.tags, (SELECT c.did FROM cards c WHERE c.nid = n.id ORDER BY c.ord LIMIT 1) AS did FROM notes n ORDER BY n.id")
      .all() as { id: number | bigint; mid: number | bigint; flds: string; tags: string; did: number | bigint | null }[];
    return { models, decks, notes };
  } finally {
    db.close();
  }
}

const pickField = (fields: string[], values: string[], names: RegExp, fallback: number) => {
  const i = fields.findIndex((f) => names.test(f));
  return values[i >= 0 ? i : fallback] ?? "";
};

export function parseAnkiPackage(bytes: Uint8Array): CsvParseResult {
  if (bytes.byteLength > ANKI_MAX_BYTES) return { rows: [], errors: [], warnings: [], fatal: "Anki 牌组超过 10 MB（媒体较多时可在 Anki 中导出时取消勾选“包含媒体”）。" };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: (f) => /^collection\.anki(2|21|21b)$/.test(f.name) });
  } catch {
    return { rows: [], errors: [], warnings: [], fatal: "不是有效的 Anki 牌组（.apkg）。" };
  }
  let data = entries["collection.anki21b"];
  if (data) data = new Uint8Array(zstdDecompressSync(data));
  data ??= entries["collection.anki21"] ?? entries["collection.anki2"];
  if (!data) return { rows: [], errors: [], warnings: [], fatal: "牌组中没有找到卡片数据。" };
  const file = path.join(tmpdir(), `zl-anki-${randomUUID()}.db`);
  let col: ReturnType<typeof readCollection>;
  try {
    writeFileSync(file, data);
    col = readCollection(file);
  } catch {
    return { rows: [], errors: [], warnings: [], fatal: "无法读取这个 Anki 牌组，可能来自不支持的版本。" };
  } finally {
    rmSync(file, { force: true });
  }
  const warnings: string[] = [];
  let media = 0;
  const records = col.notes.map((n, i) => {
    const model = col.models.get(String(n.mid)) ?? { name: "", cloze: false, fields: [] };
    const values = n.flds.split("\x1f").map(ankiHtmlToMarkdown);
    if (/（图片：/.test(values.join(""))) media++;
    const deck = n.did !== null ? (col.decks.get(String(n.did)) ?? "") : "";
    const topic = deck.split("::").pop()!.trim().slice(0, 50);
    const tags = n.tags.trim().split(/\s+/).filter(Boolean).slice(0, 10).map((t) => t.replace(/::/g, "/").slice(0, 30)).join("|");
    const base = { topic: topic === "Default" || topic === "默认" ? "" : topic, tags, source_note: `Anki：${deck || model.name}`.slice(0, 200) };
    if (model.cloze || /\{\{c\d+::/.test(values[0] ?? "")) {
      const { prompt, blanks } = clozeToBlank(values[0] ?? "");
      return { line: i + 1, data: { ...base, prompt, type: "blank", answer: blanks.join("||"), answer_md: values[1] ?? "" } };
    }
    return {
      line: i + 1,
      data: { ...base, prompt: pickField(model.fields, values, /^(front|正面|question|问题)$/i, 0), answer_md: pickField(model.fields, values, /^(back|背面|answer|答案)$/i, 1) },
    };
  });
  if (media) warnings.push(`${media} 张卡片含图片或音频，已保留为文字说明（如“（图片：a.png）”），媒体文件不会导入。`);
  warnings.push(`读取了 ${col.notes.length} 条笔记（Anki 中一条笔记可能对应多张卡片）。`);
  return validateQuestionRecords(["prompt", "answer_md", "topic", "tags", "type", "answer", "source_note"], records, [], warnings, ANKI_MAX_NOTES);
}
