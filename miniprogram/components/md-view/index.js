/* global Component */
const { download } = require("../../utils/api");
const { mathToText } = require("../../utils/math-text");

/** rich-text draws no formulas: they become plain text (1 ≤ n ≤ 10⁵), or their source when there is no plain form. */
function formula(tex) {
  const text = mathToText(tex.trim());
  return text === null ? { name: "code", children: [{ type: "text", text: tex.trim() }] } : { name: "span", children: [{ type: "text", text }] };
}

function inline(value) {
  const nodes = [];
  const inlinePattern = /!\[([^\]]*)\]\((https:\/\/[^\s)]+|\/api\/attachments\/[0-9a-f-]{36})\)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\$\$([^$]+)\$\$|\\\((.+?)\\\)|\$([^\s$\u3400-\u9fff](?:[^$\u3400-\u9fff]*[^\s$\u3400-\u9fff])?)\$(?![0-9A-Za-z])/gi;
  let start = 0;
  for (const match of value.matchAll(inlinePattern)) {
    if (match.index > start) nodes.push({ type: "text", text: value.slice(start, match.index) });
    if (match[2]) nodes.push({ name: "img", attrs: { alt: match[1], src: match[2], style: "max-width:100%;height:auto" } });
    else if (match[7] || match[8] || match[9]) nodes.push(formula(match[7] || match[8] || match[9]));
    else if (match[4]) nodes.push({ type: "text", text: match[3] + "（" + match[4] + "）" });
    else nodes.push({ name: match[5] ? "code" : "strong", children: [{ type: "text", text: match[5] || match[6] }] });
    start = match.index + match[0].length;
  }
  if (start < value.length) nodes.push({ type: "text", text: value.slice(start) });
  return nodes;
}

function markdown(value) {
  const nodes = [];
  let code = null;
  let diagram = false;
  let math = null;
  let list = null;
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      if (code) {
        if (diagram) nodes.push({ name: "p", attrs: { style: "color:var(--muted, #667064);font-size:0.85em" }, children: [{ type: "text", text: "流程图（图形请在网页版查看）" }] });
        nodes.push({ name: "pre", attrs: { style: "white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft, #e5ede2);padding:10px" }, children: [{ name: "code", children: [{ type: "text", text: code.join("\n") }] }] });
        code = null;
      } else {
        code = [];
        diagram = /^\s*```\s*mermaid\b/.test(line);
      }
      list = null;
      continue;
    }
    if (code) { code.push(line); continue; }
    // A formula on lines of its own.
    const edge = /^\s*(?:\$\$|\\\[|\\\])\s*$/.test(line);
    if (edge && !math) { math = []; list = null; continue; }
    if (edge) {
      nodes.push({ name: "p", attrs: { style: "text-align:center" }, children: [formula(math.join("\n"))] });
      math = null;
      continue;
    }
    if (math) { math.push(line); continue; }
    if (line.includes("|") && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] || "") && lines[index + 1].includes("|")) {
      const header = tableRow(line, "th");
      const rows = [];
      index++;
      while (lines[index + 1]?.includes("|") && lines[index + 1].trim()) {
        rows.push(tableRow(lines[++index], "td"));
      }
      nodes.push({ name: "table", attrs: { style: "width:100%;border-collapse:collapse" }, children: [
        { name: "thead", children: [header] }, { name: "tbody", children: rows },
      ] });
      list = null;
      continue;
    }
    const bullet = /^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/.exec(line);
    if (bullet) {
      const name = bullet[2] ? "ol" : "ul";
      if (list?.name !== name) {
        list = { name, children: [] };
        nodes.push(list);
      }
      list.children.push({ name: "li", children: inline(bullet[3]) });
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) nodes.push({ name: "h" + heading[1].length, children: inline(heading[2]) });
    else if (/^>\s?/.test(line)) nodes.push({ name: "blockquote", children: inline(line.replace(/^>\s?/, "")) });
    else nodes.push({ name: "p", children: inline(line) });
  }
  if (math?.length) nodes.push({ name: "p", children: [{ type: "text", text: "$$ " + math.join("\n") }] });
  if (code?.length) nodes.push({ name: "pre", children: [{ type: "text", text: code.join("\n") }] });
  return nodes;
}

function tableRow(line, cell) {
  const columns = line.trim().replace(/^\||\|$/g, "").matchAll(/(?:^|\|)((?:\\.|[^|\\])*)/g);
  return { name: "tr", children: Array.from(columns, ([, value]) => ({
    name: cell,
    attrs: { style: "border:1px solid var(--line, #dce4d9);padding:4px 6px;text-align:left;overflow-wrap:anywhere" },
    children: inline(value.trim().replace(/\\\|/g, "|")),
  })) };
}

// Attachments downloaded in this run of the mini program, by id: pages render the same
// Markdown again on every visit, and each image is fetched once.
const downloaded = new Map();
const downloading = new Map();

function attachment(id) {
  if (!downloading.has(id)) {
    downloading.set(id, download("attachment?id=" + id).then((file) => {
      downloaded.set(id, file);
      return file;
    }, (error) => {
      downloading.delete(id);
      throw error;
    }));
  }
  return downloading.get(id);
}

Component({
  properties: { source: { type: String, value: "", observer: "render" } },
  data: { nodes: [] },
  methods: {
    async render(source) {
      const nodes = markdown(source || "");
      const jobs = [];
      function visit(node) {
        const path = node.attrs?.src;
        if (path?.startsWith("/api/attachments/")) {
          const id = path.slice("/api/attachments/".length);
          if (downloaded.has(id)) node.attrs.src = downloaded.get(id);
          else {
            delete node.attrs.src;
            jobs.push(attachment(id).then((file) => { node.attrs.src = file; }).catch(() => {}));
          }
        }
        for (const child of node.children || []) visit(child);
      }
      nodes.forEach(visit);
      this.setData({ nodes });
      if (jobs.length) {
        await Promise.all(jobs);
        if (source === this.data.source) this.setData({ nodes });
      }
    },
  },
});
