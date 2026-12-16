import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ankiHtmlToMarkdown, clozeToBlank, parseAnkiPackage } from "@/features/import-export/anki";

/** A minimal Anki 2.1 collection (legacy schema: models and decks as JSON in `col`). */
function fakeDeck(): Uint8Array {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "anki-test-"));
  const file = path.join(dir, "c.db");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE col (models TEXT, decks TEXT);
    CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, flds TEXT, tags TEXT);
    CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER);`);
  db.prepare("INSERT INTO col VALUES (?, ?)").run(
    JSON.stringify({ "1": { name: "Basic", type: 0, flds: [{ name: "Front" }, { name: "Back" }] }, "2": { name: "Cloze", type: 1, flds: [{ name: "Text" }, { name: "Extra" }] } }),
    JSON.stringify({ "10": { name: "面试::计算机网络" }, "1": { name: "Default" } }),
  );
  db.prepare("INSERT INTO notes VALUES (1, 1, ?, ?)").run("什么是 <b>TCP</b>？\x1f面向连接的协议<br>可靠传输&nbsp;&amp; 有序", " 网络 tcp::基础 ");
  db.prepare("INSERT INTO notes VALUES (2, 2, ?, '')").run("强缓存由 {{c1::Cache-Control}} 和 {{c2::Expires::旧}} 控制\x1f说明");
  db.prepare("INSERT INTO notes VALUES (3, 1, ?, '')").run("<img src=\"a.png\">图上是什么？\x1f答案[sound:x.mp3]");
  db.exec("INSERT INTO cards VALUES (1, 1, 10, 0), (2, 2, 10, 0), (3, 2, 10, 1), (4, 3, 1, 0)");
  db.close();
  const bytes = readFileSync(file);
  rmSync(dir, { recursive: true, force: true });
  return zipSync({ "collection.anki21": new Uint8Array(bytes), media: new TextEncoder().encode("{}") });
}

describe("Anki import", () => {
  it("turns notes into questions: basic, cloze as blanks, decks as topics, tags kept", () => {
    const res = parseAnkiPackage(fakeDeck());
    expect(res.fatal).toBeUndefined();
    expect(res.errors).toEqual([]);
    expect(res.rows.map((r) => [r.type, r.prompt, r.topic, r.tags])).toEqual([
      ["essay", "什么是 **TCP**？", "计算机网络", ["网络", "tcp/基础"]],
      ["blank", "强缓存由 ___ 和 ___（旧） 控制", "计算机网络", []],
      ["essay", "（图片：a.png）图上是什么？", "", []],
    ]);
    expect(res.rows[0].answerMd).toBe("面向连接的协议\n可靠传输 & 有序");
    expect(res.rows[1].answerKey).toEqual({ blanks: [["Cache-Control"], ["Expires"]], ordered: true, caseSensitive: false });
    expect(res.rows[2].answerMd).toBe("答案");
    expect(res.warnings.join("")).toMatch(/1 张卡片含图片或音频/);
  });

  it("rejects files that are not Anki decks", () => {
    expect(parseAnkiPackage(new TextEncoder().encode("hello")).fatal).toMatch(/不是有效的 Anki 牌组/);
    expect(parseAnkiPackage(zipSync({ "x.txt": new Uint8Array([1]) })).fatal).toMatch(/没有找到卡片数据/);
  });

  it("converts Anki HTML and cloze syntax", () => {
    expect(ankiHtmlToMarkdown("<div>a</div><div>b&lt;c&#x41;</div>")).toBe("a\nb<cA");
    expect(clozeToBlank("{{c1::x}} 和 {{c1::y::提示}}")).toEqual({ prompt: "___ 和 ___（提示）", blanks: ["x", "y"] });
  });
});
