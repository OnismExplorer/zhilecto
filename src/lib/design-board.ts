/**
 * The board of a 系统设计题 (pure; shared by server and browser): components, the connections
 * between them, notes and groups. It is stored as data, not as a picture, so it can be edited on
 * any device, drawn at any size, compared as text and read by any AI model (boardText).
 */
import { z } from "zod";

export const NODE_KINDS = ["client", "gateway", "service", "cache", "database", "queue", "storage", "external", "note", "group"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export const KIND_LABEL: Record<NodeKind, string> = {
  client: "客户端",
  gateway: "网关",
  service: "服务",
  cache: "缓存",
  database: "数据库",
  queue: "消息队列",
  storage: "对象存储",
  external: "外部系统",
  note: "便签",
  group: "分组",
};

export const BOARD_LIMITS = { nodes: 60, edges: 120, label: 40, note: 200 } as const;
/** Positions are whole numbers within this distance of the origin. */
const FAR = 20_000;
const id = z.string().regex(/^[a-z0-9]{1,8}$/);
const place = z.number().int().min(-FAR).max(FAR);

export const boardSchema = z
  .object({
    nodes: z
      .array(
        z
          .object({
            id,
            kind: z.enum(NODE_KINDS),
            label: z.string().max(BOARD_LIMITS.note),
            x: place,
            y: place,
            /** Groups only: their size. */
            w: z.number().int().min(80).max(4000).optional(),
            h: z.number().int().min(80).max(4000).optional(),
          })
          .strict(),
      )
      .max(BOARD_LIMITS.nodes, `画板最多 ${BOARD_LIMITS.nodes} 个组件`),
    edges: z
      .array(
        z
          .object({
            id,
            from: id,
            to: id,
            label: z.string().max(BOARD_LIMITS.label),
            /** Drawn dashed: the caller does not wait (message, event, replication). */
            async: z.boolean().optional(),
          })
          .strict(),
      )
      .max(BOARD_LIMITS.edges, `画板最多 ${BOARD_LIMITS.edges} 条连线`),
  })
  .strict()
  .refine((b) => new Set([...b.nodes, ...b.edges].map((x) => x.id)).size === b.nodes.length + b.edges.length, "画板数据无效：标识重复")
  .refine((b) => {
    const linkable = new Set(b.nodes.filter((n) => canLink(n.kind)).map((n) => n.id));
    return b.edges.every((e) => e.from !== e.to && linkable.has(e.from) && linkable.has(e.to));
  }, "画板数据无效：连线没有连到组件");
export type Board = z.output<typeof boardSchema>;
export type BoardNode = Board["nodes"][number];
export type BoardEdge = Board["edges"][number];
export const EMPTY_BOARD: Board = { nodes: [], edges: [] };

/** Notes and groups say something about the design; connections go between components. */
export const canLink = (kind: NodeKind) => kind !== "note" && kind !== "group";
export const isEmptyBoard = (b: Board | null | undefined) => !b?.nodes.length;
export const nameOf = (n: Pick<BoardNode, "kind" | "label">) => n.label.trim() || KIND_LABEL[n.kind];

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export const GRID = 8;
export const COMPONENT = { w: 152, h: 56 } as const;
const NOTE_W = 168;
const NOTE_LINE = 18;
export const GROUP = { w: 320, h: 208 } as const;
export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };

/** Width of a character in ems: full-width ones fill a square, the rest are about half. */
const charWidth = (c: string) => (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(c) ? 1 : /[A-Zmw@%]/.test(c) ? 0.68 : /[ilj.,:;'|!]/.test(c) ? 0.3 : 0.56);
export const textWidth = (s: string) => [...s].reduce((n, c) => n + charWidth(c), 0);

/** Text broken into lines of at most `width` ems, at spaces where there are any; the last line ends in … when cut. */
export function wrapText(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.match(/[\x21-\x7e]+\s*|\s+|[^\x21-\x7e\s]/g) ?? []) {
      if (textWidth(line + word.trimEnd()) <= width) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = "";
      for (const c of word.trimStart()) {
        if (line && textWidth(line + c) > width) {
          lines.push(line);
          line = "";
        }
        line += c;
      }
    }
    lines.push(line.trimEnd());
  }
  while (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && textWidth(last) > width - 1) last = [...last].slice(0, -1).join("");
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

/** A note's lines as they are drawn (13px text). */
export const noteLines = (n: BoardNode) => wrapText(nameOf(n), (NOTE_W - 24) / 13, 12);

export function rectOf(n: BoardNode): Rect {
  if (n.kind === "group") return { x: n.x, y: n.y, w: n.w ?? GROUP.w, h: n.h ?? GROUP.h };
  if (n.kind === "note") return { x: n.x, y: n.y, w: NOTE_W, h: noteLines(n).length * NOTE_LINE + 20 };
  return { x: n.x, y: n.y, ...COMPONENT };
}
export const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const within = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const overlap = (a: Rect, b: Rect, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Everything on the board, with a margin. */
export function bounds(b: Board, margin = 24): Rect {
  if (!b.nodes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const rects = b.nodes.map(rectOf);
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  return { x: x - margin, y: y - margin, w: Math.max(...rects.map((r) => r.x + r.w)) - x + 2 * margin, h: Math.max(...rects.map((r) => r.y + r.h)) - y + 2 * margin };
}

/** Where the line from the middle of `r` to `p` leaves `r`, a little outside its border. */
function exit(r: Rect, p: Point, gap: number): Point {
  const c = centre(r), dx = p.x - c.x, dy = p.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min((r.w / 2 + gap) / Math.max(1e-6, Math.abs(dx)), (r.h / 2 + gap) / Math.max(1e-6, Math.abs(dy)));
  return { x: c.x + dx * t, y: c.y + dy * t };
}

export type EdgeLine = { from: Point; to: Point; middle: Point; /** Bent: the control point of the curve. */ bend: Point | null };

const onCurve = (a: Point, c: Point, z: Point, t: number): Point => ({ x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * c.x + t * t * z.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * c.y + t * t * z.y });

/**
 * The line of a connection: straight, or bent around the components it would otherwise run
 * behind (it would look connected to them). Two that go both ways run side by side.
 */
export function edgeLine(b: Board, e: BoardEdge): EdgeLine | null {
  const a = b.nodes.find((n) => n.id === e.from), z = b.nodes.find((n) => n.id === e.to);
  if (!a || !z) return null;
  const ra = rectOf(a), rz = rectOf(z), ca = centre(ra), cz = centre(rz);
  const len = Math.hypot(cz.x - ca.x, cz.y - ca.y) || 1;
  const normal = { x: -(cz.y - ca.y) / len, y: (cz.x - ca.x) / len };
  const off = (p: Point, d: number): Point => ({ x: p.x + normal.x * d, y: p.y + normal.y * d });
  const middle = { x: (ca.x + cz.x) / 2, y: (ca.y + cz.y) / 2 };
  const others = b.nodes.filter((n) => n !== a && n !== z && n.kind !== "group").map(rectOf).map((r) => ({ x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 }));
  const line = (d: number): EdgeLine => {
    const c = off(middle, d);
    const from = exit(ra, d ? c : cz, 2), to = exit(rz, d ? c : ca, 5);
    return { from, to, bend: d ? c : null, middle: d ? onCurve(from, c, to, 0.5) : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } };
  };
  const clear = (l: EdgeLine) => {
    const c = l.bend ?? l.middle;
    for (let i = 1; i < 32; i++) if (others.some((r) => within(r, onCurve(l.from, c, l.to, i / 32)))) return false;
    return true;
  };
  const straight = line(0);
  if (!clear(straight)) {
    for (const d of [90, 150, 220, 300, 390, 480]) for (const side of [1, -1]) if (clear(line(d * side))) return line(d * side);
    return straight;
  }
  if (!b.edges.some((o) => o.from === e.to && o.to === e.from)) return straight;
  return { from: off(straight.from, 9), to: off(straight.to, 9), middle: off(straight.middle, 9), bend: null };
}

/** The connection as an SVG path; `short`: ends before the arrow's tip. */
export function edgePath({ from, to, bend }: EdgeLine, short = 0): string {
  const back = bend ?? from;
  const len = Math.hypot(to.x - back.x, to.y - back.y) || 1;
  const end = { x: to.x - ((to.x - back.x) / len) * short, y: to.y - ((to.y - back.y) / len) * short };
  return `M${from.x} ${from.y}${bend ? `Q${bend.x} ${bend.y} ` : "L"}${end.x} ${end.y}`;
}

/** The topmost component (or note) at a point, then the smallest group. */
export function nodeAt(b: Board, p: Point): BoardNode | null {
  const hits = b.nodes.filter((n) => within(rectOf(n), p));
  return hits.filter((n) => n.kind !== "group").pop() ?? hits.sort((x, y) => rectOf(x).w * rectOf(x).h - rectOf(y).w * rectOf(y).h)[0] ?? null;
}

// ---------------------------------------------------------------------------
// Changes: each returns a new board
// ---------------------------------------------------------------------------

const snap = (v: number) => Math.max(-FAR, Math.min(FAR, Math.round(v / GRID) * GRID)) || 0;

export function newId(b: Board): string {
  const used = new Set([...b.nodes, ...b.edges].map((x) => x.id));
  for (let i = b.nodes.length + b.edges.length + 1; ; i++) if (!used.has(`n${i}`)) return `n${i}`;
}

/**
 * Adds a component where there is room in the part of the board on screen: next to `beside`,
 * first along the longer side of the screen (to the right, on a phone downwards), otherwise the
 * free place nearest to where the first one goes.
 */
export function addNode(b: Board, kind: NodeKind, screen: Rect, beside?: string | null): { board: Board; id: string } {
  const node: BoardNode = { id: newId(b), kind, label: "", x: 0, y: 0, ...(kind === "group" ? GROUP : {}) };
  const size = rectOf(node);
  const wide = screen.w >= screen.h;
  const anchor = b.nodes.find((n) => n.id === beside && n.kind !== "group");
  const a = anchor && rectOf(anchor);
  const step = { x: (a ? (a.w + size.w) / 2 : size.w) + 88, y: (a ? (a.h + size.h) / 2 : size.h) + 48 };
  const from = a
    ? { x: a.x + a.w / 2 - size.w / 2, y: a.y + a.h / 2 - size.h / 2 }
    : kind === "group" || b.nodes.length
      ? { x: screen.x + (screen.w - size.w) / 2, y: screen.y + (screen.h - size.h) / 2 }
      : wide
        ? { x: screen.x + 40, y: screen.y + (screen.h - size.h) / 2 }
        : { x: screen.x + (screen.w - size.w) / 2, y: screen.y + 40 };
  const taken = b.nodes.filter((n) => (n.kind === "group") === (kind === "group")).map(rectOf);
  const free = (p: Point) => !taken.some((r) => overlap({ ...size, x: snap(p.x), y: snap(p.y) }, r, 12));
  const seen = (p: Point) => p.x >= screen.x + 8 && p.y >= screen.y + 8 && p.x + size.w <= screen.x + screen.w - 8 && p.y + size.h <= screen.y + screen.h - 8;
  const sides = wide ? [[1, 0], [0, 1], [0, -1], [-1, 0]] : [[0, 1], [1, 0], [-1, 0], [0, -1]];
  const places: Point[] = a ? [] : [from];
  for (let ring = 1; ring <= 9; ring++) for (const [dx, dy] of [...sides, [1, 1], [-1, 1], [1, -1], [-1, -1]]) places.push({ x: from.x + dx * ring * step.x, y: from.y + dy * ring * step.y });
  const p = places.find((x) => free(x) && seen(x)) ?? places.find(free) ?? from;
  node.x = snap(p.x);
  node.y = snap(p.y);
  // Groups lie under everything else.
  return { board: { ...b, nodes: kind === "group" ? [node, ...b.nodes] : [...b.nodes, node] }, id: node.id };
}

/** What moves along with a node: a group takes the components whose middle is inside it. */
export function carried(b: Board, nodeId: string): Set<string> {
  const node = b.nodes.find((n) => n.id === nodeId);
  if (node?.kind !== "group") return new Set([nodeId]);
  const r = rectOf(node);
  return new Set([nodeId, ...b.nodes.filter((n) => n.id !== nodeId && within(r, centre(rectOf(n))) && rectOf(n).w * rectOf(n).h < r.w * r.h).map((n) => n.id)]);
}

export function moveNodes(b: Board, ids: ReadonlySet<string>, dx: number, dy: number): Board {
  return { ...b, nodes: b.nodes.map((n) => (ids.has(n.id) ? { ...n, x: snap(n.x + dx), y: snap(n.y + dy) } : n)) };
}

export function resizeGroup(b: Board, nodeId: string, w: number, h: number): Board {
  const size = (v: number) => Math.max(96, Math.min(4000, Math.round(v / GRID) * GRID));
  return { ...b, nodes: b.nodes.map((n) => (n.id === nodeId && n.kind === "group" ? { ...n, w: size(w), h: size(h) } : n)) };
}

export function rename(b: Board, itemId: string, label: string): Board {
  return { nodes: b.nodes.map((n) => (n.id === itemId ? { ...n, label } : n)), edges: b.edges.map((e) => (e.id === itemId ? { ...e, label } : e)) };
}

/** Connects two components; an existing connection in that direction is returned as it is, null when they cannot be connected. */
export function connect(b: Board, from: string, to: string): { board: Board; id: string } | null {
  const linkable = (x: string) => b.nodes.some((n) => n.id === x && canLink(n.kind));
  if (from === to || !linkable(from) || !linkable(to)) return null;
  const known = b.edges.find((e) => e.from === from && e.to === to);
  if (known) return { board: b, id: known.id };
  // Messages through a queue are not waited for.
  const queue = b.nodes.some((n) => (n.id === from || n.id === to) && n.kind === "queue");
  const edge: BoardEdge = { id: newId(b), from, to, label: "", ...(queue ? { async: true } : {}) };
  return { board: { ...b, edges: [...b.edges, edge] }, id: edge.id };
}

export function changeEdge(b: Board, edgeId: string, change: { async?: boolean; reverse?: boolean }): Board {
  return {
    ...b,
    edges: b.edges.map((e) => {
      if (e.id !== edgeId) return e;
      const { async: was, ...rest } = e;
      const dashed = change.async ?? was;
      return { ...rest, ...(change.reverse ? { from: e.to, to: e.from } : {}), ...(dashed ? { async: true } : {}) };
    }),
  };
}

export function remove(b: Board, itemId: string): Board {
  return { nodes: b.nodes.filter((n) => n.id !== itemId), edges: b.edges.filter((e) => e.id !== itemId && e.from !== itemId && e.to !== itemId) };
}

export function duplicate(b: Board, nodeId: string): { board: Board; id: string } | null {
  const node = b.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  const copy = { ...node, id: newId(b), x: snap(node.x + 24), y: snap(node.y + rectOf(node).h + 24) };
  return { board: { ...b, nodes: node.kind === "group" ? [copy, ...b.nodes] : [...b.nodes, copy] }, id: copy.id };
}

// ---------------------------------------------------------------------------
// As text
// ---------------------------------------------------------------------------

/** The board in words: what is on it, what is connected to what, the notes. */
export function boardText(b: Board | null | undefined): string {
  if (!b || !b.nodes.length) return "";
  const parts = b.nodes.filter((n) => canLink(n.kind));
  // Components with the same name are told apart by a number.
  const names = new Map<string, string>();
  for (const n of parts) {
    const same = parts.filter((o) => nameOf(o) === nameOf(n));
    names.set(n.id, same.length > 1 ? `${nameOf(n)} ${same.indexOf(n) + 1}` : nameOf(n));
  }
  const groups = b.nodes.filter((n) => n.kind === "group");
  const inside = (n: BoardNode) => groups.filter((g) => carried(b, g.id).has(n.id)).map(nameOf);
  const linked = new Set(b.edges.flatMap((e) => [e.from, e.to]));
  const line = (n: BoardNode) => {
    const notes = [n.label.trim() && n.label.trim() !== KIND_LABEL[n.kind] ? KIND_LABEL[n.kind] : "", inside(n).length ? `在「${inside(n).join("」「")}」内` : "", linked.has(n.id) ? "" : "没有连线"].filter(Boolean);
    return `- ${names.get(n.id)}${notes.length ? `（${notes.join("，")}）` : ""}`;
  };
  const notes = b.nodes.filter((n) => n.kind === "note" && n.label.trim());
  return [
    parts.length ? `组件：\n${parts.map(line).join("\n")}` : "",
    b.edges.length ? `连线：\n${b.edges.map((e) => `- ${names.get(e.from)} → ${names.get(e.to)}${e.label.trim() ? `：${e.label.trim()}` : ""}${e.async ? "（异步）" : ""}`).join("\n")}` : "",
    notes.length ? `便签：\n${notes.map((n) => `- ${n.label.trim().replace(/\s*\n\s*/g, " ")}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The whole answer to a 系统设计题 in words, for comparing with the key points and for an AI model. */
export const designText = (answer: { board: Board; text: string }) =>
  [isEmptyBoard(answer.board) ? "" : `【架构图】\n${boardText(answer.board)}`, answer.text.trim() ? `【说明】\n${answer.text.trim()}` : ""].filter(Boolean).join("\n\n");
