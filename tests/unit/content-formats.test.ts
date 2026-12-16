import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseQuestionXlsx } from "@/features/import-export/csv";
import { readXlsx, writeXlsx } from "@/features/import-export/xlsx";
import { normalizePath, normalizeWikiImages, resolveImages, rewriteLocalImages } from "@/features/import-export/markdown-batch";
import { externalImages, rewriteImages } from "@/features/attachments/localize";
import { referencedAttachments, sniffMedia } from "@/features/attachments/media";
import { isPrivateAddress } from "@/lib/safe-fetch";
import { safeUrl } from "@/components/markdown";
import { tinyPng } from "../support/images";

describe("xlsx", () => {
  it("round-trips text with markup characters, newlines and OOXML escape lookalikes", () => {
    const header = ["prompt", "answer_md"];
    const rows = [
      ["<a> & \"b\"", "第一行\n第二行"],
      ["literal _x000D_ stays", "=SUM(1) is text"],
    ];
    const back = readXlsx(writeXlsx("题库", header, rows));
    expect(back.name).toBe("题库");
    expect(back.rows.map((r) => r.cells)).toEqual([header, ...rows]);
  });

  it("reads the third-party sample workbook with row numbers for errors", () => {
    const res = parseQuestionXlsx(new Uint8Array(readFileSync("fixtures/questions-sample.xlsx")));
    expect(res.fatal).toBeUndefined();
    expect(res.rows).toHaveLength(20);
    expect(res.rows[0].line).toBe(2);
  });

  it("reports the sheet row number and column of invalid cells", () => {
    const bytes = writeXlsx("s", ["prompt", "answer_md", "difficulty"], [["ok", "a", "easy"], ["", "a", "medium"], ["x", "a", "extreme"]]);
    const res = parseQuestionXlsx(bytes);
    expect(res.errors.map((e) => [e.line, e.column])).toEqual([
      [3, "prompt"],
      [4, "difficulty"],
    ]);
  });

  it("explains missing columns and non-workbook files", () => {
    expect(parseQuestionXlsx(writeXlsx("s", ["title"], [["x"]])).fatal).toMatch(/缺少必填列/);
    expect(parseQuestionXlsx(strToU8("plain text")).fatal).toMatch(/不是有效的 Excel/);
    expect(parseQuestionXlsx(zipSync({ "a.txt": strToU8("x") })).fatal).toMatch(/不是有效的 Excel/);
  });
});

describe("batch Markdown paths and images", () => {
  it("normalizes archive paths and rejects escapes", () => {
    expect(normalizePath("a/./b/../c.png")).toBe("a/c.png");
    expect(normalizePath("a\\b.md")).toBe("a/b.md");
    expect(normalizePath("../etc/passwd")).toBeNull();
  });

  it("resolves relative paths, falls back to a unique file name, ignores URLs", () => {
    const available = new Set(["img/a.png", "assets/deep/b%20c.png".replace("%20", " ")]);
    const md = "![](../img/a.png) ![](b%20c.png) ![](https://x.y/z.png) ![](/api/attachments/x) ![](nope.png)";
    expect(resolveImages("notes/n.md", md, available)).toEqual([
      { raw: "../img/a.png", resolved: "img/a.png" },
      { raw: "b%20c.png", resolved: "assets/deep/b c.png" },
      { raw: "nope.png", resolved: null },
    ]);
    expect(rewriteLocalImages('![x](../img/a.png "t")', new Map([["../img/a.png", "/api/attachments/1"]]))).toBe('![x](/api/attachments/1 "t")');
    expect(normalizeWikiImages("![[my pic.png|200]] ![[note]]")).toBe("![](my%20pic.png) ![[note]]");
  });

  it("finds and rewrites external image references only", () => {
    const md = "![a](https://h/x.png) [link](https://h/x.png) ![b](http://h/y.png)";
    expect(externalImages(md)).toEqual(["https://h/x.png"]);
    expect(rewriteImages(md, new Map([["https://h/x.png", "/api/attachments/1"]]))).toBe(
      "![a](/api/attachments/1) [link](https://h/x.png) ![b](http://h/y.png)",
    );
  });
});

describe("uploads and URLs", () => {
  it("sniffs media by content, never by name", () => {
    expect(sniffMedia(tinyPng())).toMatchObject({ kind: "image", mime: "image/png" });
    expect(sniffMedia(strToU8('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffMedia(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toMatchObject({ kind: "audio", mime: "audio/webm" });
    expect(referencedAttachments("![](/api/attachments/11111111-2222-4333-8444-555555555555) x")).toEqual(["11111111-2222-4333-8444-555555555555"]);
  });

  it("blocks private, loopback, link-local and mapped addresses for server-side fetches", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("allows only https images, own attachments and safe link protocols in Markdown", () => {
    expect(safeUrl("/api/attachments/11111111-2222-4333-8444-555555555555", "src")).not.toBe("");
    expect(safeUrl("/api/attachments/11111111-2222-4333-8444-555555555555?bank=abcdefghijklmnop", "src")).not.toBe("");
    expect(safeUrl("/api/other", "src")).toBe("");
    expect(safeUrl("http://x/y.png", "src")).toBe("");
    expect(safeUrl("javascript:alert(1)", "href")).toBe("");
  });
});
