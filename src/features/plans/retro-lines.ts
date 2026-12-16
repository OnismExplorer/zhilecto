/** 面试复盘: the asked questions, one per line — list markers dropped, blank lines and repeats skipped. */
export const retroLines = (text: string) =>
  [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.、)）])\s*/, "").trim()).filter(Boolean))];
