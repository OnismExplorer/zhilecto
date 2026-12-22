"use client";

import { clsx } from "clsx";
import type { SimulationNodeDatum } from "d3-force";
import { ArrowUpRight, BookOpen, ChevronRight, ClipboardCheck, Expand, FolderOpen, Hash, History, List, Locate, Minus, Network, Pause, Play, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { TYPE_LABEL } from "@/lib/question-types";
import { RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import type { GraphData, GraphLink, GraphNode, GraphNodeKind } from "../service";
import { createLayout, LARGE_GRAPH, type LayoutCommand, type LayoutUpdate } from "../layout";
import { SearchField } from "@/components/ui/search-field";
import { addArc, addRating, arcPoint, clip, emptyMastery, LabelPlacer, masteryTotal, territoryInk, textMeasurer, type Mastery } from "../paint";
import { scrollArea } from "@/components/ui/scroll-area";

/** `terr`: index of the top-level topic whose territory the node belongs to (-1: none). */
type SimNode = GraphNode & SimulationNodeDatum & { r: number; born: number; terr: number };
/** `shape`: the members that outline it (topics and knowledge items; questions sit right next to them). */
type Territory = { i: number; root: SimNode; members: SimNode[]; shape: SimNode[] };
const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Marks grow more slowly than the space around them when zooming in (world radius multiplier). */
const markScale = (k: number) => (k > 1 ? Math.pow(k, -0.55) : 1);
type SimLink = { source: SimNode; target: SimNode; kind: GraphLink["kind"]; phase: number };

type LayoutClient = { send: (cmd: LayoutCommand) => void; close: () => void };

/** The force layout in a Web Worker, or in short main-thread slices where workers are unavailable. */
function startLayout(onUpdate: (u: LayoutUpdate) => void): LayoutClient {
  try {
    const worker = new Worker(new URL("../layout.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<LayoutUpdate>) => onUpdate(e.data);
    return { send: (cmd) => worker.postMessage(cmd), close: () => worker.terminate() };
  } catch {
    const layout = createLayout(onUpdate, 6);
    return { send: (cmd) => layout.run(cmd), close: () => layout.run({ type: "stop" }) };
  }
}

/** Nodes bucketed by position, so hit testing a pointer looks at a few nodes instead of all of them. */
const CELL = 48;
function buildGrid(nodes: SimNode[]) {
  const grid = new Map<string, SimNode[]>();
  for (const n of nodes) {
    if (n.x === undefined) continue;
    const key = `${Math.floor(n.x / CELL)}:${Math.floor(n.y! / CELL)}`;
    const cell = grid.get(key);
    if (cell) cell.push(n);
    else grid.set(key, [n]);
  }
  return grid;
}
type View = { x: number; y: number; k: number };

const KIND_LABEL: Record<GraphNodeKind, string> = { topic: "专题", knowledge: "知识点", tag: "标签", question: "题目" };
const KIND_ICON = { topic: FolderOpen, knowledge: BookOpen, tag: Hash, question: ClipboardCheck } as const;
const rawId = (id: string) => id.slice(2);

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function radius(n: GraphNode) {
  if (n.kind === "topic") return 11 + Math.sqrt(n.weight) * 1.6;
  if (n.kind === "knowledge") return 6 + Math.sqrt(n.weight) * 1.4;
  if (n.kind === "tag") return 4.5 + Math.sqrt(n.weight) * 0.5;
  return 3.6;
}

type Palette = Record<GraphNodeKind, string> & {
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  paper: string;
  surface: string;
  again: string;
  good: string;
  hard: string;
  /** A plant whose review is due turns this colour (gold-brown). */
  autumn: string;
  dark: boolean;
  sans: string;
  serif: string;
};

function readPalette(): Palette {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    topic: v("--graph-topic"),
    knowledge: v("--graph-knowledge"),
    tag: v("--graph-tag"),
    question: v("--graph-question"),
    ink: v("--ink"),
    ink2: v("--ink-2"),
    ink3: v("--ink-3"),
    line: v("--line-strong"),
    paper: v("--paper"),
    surface: v("--surface"),
    again: v("--again"),
    good: v("--good"),
    hard: v("--hard"),
    autumn: v("--sun"),
    dark: s.colorScheme === "dark" || s.getPropertyValue("color-scheme").trim() === "dark",
    sans: `${v("--font-geist-sans") || "ui-sans-serif"}, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif`,
    serif: `${v("--font-fraunces") || "Georgia"}, "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif`,
  };
}

/**
 * The colour a question is drawn in: how well it is known (the map shows where the weak spots are);
 * a known question whose review is due fades to autumn.
 */
function ratingInk(pal: Palette, rating: Rating | null | undefined, due = false) {
  if (due && rating) return pal.autumn;
  return rating === "good" ? pal.good : rating === "hard" ? pal.hard : rating === "again" ? pal.again : pal.ink3;
}

/**
 * A question as a plant, once it is big enough on screen to read: 熟悉 a small pine (three tiers),
 * 模糊 a sprout (two leaves on a stem), 不会 and not yet studied a seed.
 */
function addPlant(path: Path2D, x: number, y: number, r: number, rating: Rating | null | undefined) {
  if (rating === "good") {
    for (const [top, half, base] of [
      [-1.35, 0.55, -0.45],
      [-0.85, 0.78, 0.15],
      [-0.35, 1.0, 0.75],
    ]) {
      path.moveTo(x, y + top * r);
      path.lineTo(x + half * r, y + base * r);
      path.lineTo(x - half * r, y + base * r);
      path.closePath();
    }
    path.rect(x - 0.16 * r, y + 0.7 * r, 0.32 * r, 0.5 * r);
  } else if (rating === "hard") {
    path.ellipse(x - 0.42 * r, y - 0.35 * r, 0.55 * r, 0.3 * r, -0.55, 0, TAU);
    path.moveTo(x + 0.97 * r, y - 0.55 * r);
    path.ellipse(x + 0.42 * r, y - 0.55 * r, 0.55 * r, 0.3 * r, 0.55, 0, TAU);
    path.rect(x - 0.1 * r, y - 0.35 * r, 0.2 * r, 1.25 * r);
  } else {
    path.moveTo(x + 0.62 * r, y);
    path.ellipse(x, y, 0.62 * r, 0.82 * r, 0.45, 0, TAU);
  }
}

/** The map on a past day while replaying: each question's last rating then, and the mastery it adds up to. */
type ReplayFrame = { day: number; rating: Map<string, Rating | null>; mastery: Map<string, Mastery> };
const CODE_RATING: Rating[] = ["again", "hard", "good"];

/** How well each knowledge item and topic is known, from the given rating of each question. */
function computeMastery(byId: Map<string, SimNode>, adj: Map<string, Set<string>>, ratingOf: (n: SimNode) => Rating | null | undefined) {
  const mastery = new Map<string, Mastery>();
  const of = (id: string) => mastery.get(id) ?? (mastery.set(id, emptyMastery()), mastery.get(id)!);
  for (const n of byId.values()) {
    if (n.kind !== "question") continue;
    const r = ratingOf(n);
    for (const m of adj.get(n.id) ?? []) if (byId.get(m)?.kind === "knowledge") addRating(of(m), r);
    if (n.topicId && byId.has(`t:${n.topicId}`)) addRating(of(`t:${n.topicId}`), r);
  }
  return mastery;
}

/**
 * Adds a node's shape to a path: circle (topic, knowledge), diamond (tag), rounded square
 * (question). Below about two pixels on screen (`tiny`) every shape is a square: it looks the same
 * and is far cheaper on thousands of marks.
 */
function addShape(path: Path2D, n: SimNode, r: number, tiny = false) {
  const x = n.x!;
  const y = n.y!;
  if (tiny) {
    path.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  } else if (n.kind === "tag") {
    path.moveTo(x, y - r * 1.25);
    path.lineTo(x + r * 1.25, y);
    path.lineTo(x, y + r * 1.25);
    path.lineTo(x - r * 1.25, y);
    path.closePath();
  } else if (n.kind === "question") {
    path.moveTo(x + r, y);
    path.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45);
  } else {
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  }
}

/**
 * The knowledge map: a force layout on a canvas with zoom, pan, pinch and drag. Each top-level
 * topic is a watercolour territory in its own colour; knowledge items are rings that show how
 * well their questions are known, questions are dots coloured by mastery. Names appear with the
 * zoom (semantic zoom) and are placed so they never overlap; hovering lights up a neighbourhood
 * with particles flowing along its links, and clicking drills down 专题 → 知识点 → 题目.
 */
export function KnowledgeGraph({ data }: { data: GraphData }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const flight = useRef<{ from: View; to: View; start: number; ms: number } | null>(null);
  const layout = useRef<LayoutClient | null>(null);
  const gen = useRef(0);
  const visibleRef = useRef<{ nodes: SimNode[]; links: SimLink[]; index: Map<string, number>; terrs: Territory[] }>({ nodes: [], links: [], index: new Map(), terrs: [] });
  const grid = useRef<{ cells: Map<string, SimNode[]>; maxR: number; at: number; stale: boolean }>({ cells: new Map(), maxR: 0, at: 0, stale: true });
  const tooltipRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<SimNode | null>(null);
  const selectedRef = useRef<string | null>(null);
  const palette = useRef<Palette | null>(null);
  const terrInk = useRef<string[]>([]);
  const labelFade = useRef(new Map<string, number>());
  const dirty = useRef(true);
  const size = useRef({ w: 800, h: 600 });
  /** 年度回放: the map as it was on a past day (ratings and mastery then), while replaying. */
  const replayRef = useRef<ReplayFrame | null>(null);
  const [replaying, setReplaying] = useState(false);

  const [showTags, setShowTags] = useState(true);
  const [showQuestions, setShowQuestions] = useState(() => data.nodes.filter((n) => n.kind === "question").length <= 400);
  const [path, setPath] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ node: SimNode; x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [listView, setListView] = useState(false);
  const focus = path.at(-1) ?? null;

  // Stable simulation nodes (positions persist across filters and drill-downs).
  const all = useMemo(() => {
    const byId = new Map<string, SimNode>();
    for (const n of data.nodes) byId.set(n.id, { ...n, r: radius(n), born: 0, terr: -1 });
    const adj = new Map<string, Set<string>>();
    const links = data.links.filter((l) => byId.has(l.source) && byId.has(l.target));
    for (const l of links) {
      if (!adj.has(l.source)) adj.set(l.source, new Set());
      if (!adj.has(l.target)) adj.set(l.target, new Set());
      adj.get(l.source)!.add(l.target);
      adj.get(l.target)!.add(l.source);
    }
    // Territories: every node belongs to the top-level topic above it (subtopics included).
    const parent = new Map<string, string>();
    for (const l of links) if (l.kind === "contains" && l.source.startsWith("t:") && l.target.startsWith("t:")) parent.set(l.target, l.source);
    const rootOf = (id: string) => {
      let r = id;
      for (let hops = 0; parent.has(r) && hops < 8; hops++) r = parent.get(r)!;
      return r;
    };
    const roots: SimNode[] = [];
    const rootIndex = new Map<string, number>();
    for (const n of byId.values()) {
      if (n.kind === "topic" && rootOf(n.id) === n.id) {
        rootIndex.set(n.id, roots.length);
        roots.push(n);
      }
    }
    for (const n of byId.values()) {
      const t = n.kind === "topic" ? n.id : n.kind !== "tag" && n.topicId ? `t:${n.topicId}` : null;
      if (t && byId.has(t)) n.terr = rootIndex.get(rootOf(t)) ?? -1;
    }
    // How well each knowledge item and topic is known, from the last rating of its questions.
    const mastery = computeMastery(byId, adj, (n) => n.rating);
    return { byId, adj, links, roots, mastery };
  }, [data]);

  const neighbors = useCallback((id: string) => all.adj.get(id) ?? new Set<string>(), [all]);

  /** 年度回放: shows the map as it was `day` days after the history starts; returns that day's counts. */
  const questionIds = useMemo(() => data.nodes.filter((n) => n.kind === "question").map((n) => n.id), [data]);
  const showDay = useCallback(
    (day: number | null) => {
      if (day === null) {
        replayRef.current = null;
        dirty.current = true;
        return { good: 0, hard: 0, again: 0 };
      }
      const rating = new Map<string, Rating | null>();
      for (const [q, d, r] of data.history.events) {
        if (d > day) break;
        rating.set(questionIds[q], CODE_RATING[r]);
      }
      replayRef.current = { day, rating, mastery: computeMastery(all.byId, all.adj, (n) => rating.get(n.id) ?? null) };
      dirty.current = true;
      const counts = { good: 0, hard: 0, again: 0 };
      for (const r of rating.values()) if (r) counts[r]++;
      return counts;
    },
    [all, data.history.events, questionIds],
  );

  // Which nodes are on screen: everything (filtered), or the drilled-into neighbourhood.
  const visibleIds = useMemo(() => {
    const kindOk = (id: string) => {
      const n = all.byId.get(id)!;
      return (n.kind !== "tag" || showTags) && (n.kind !== "question" || showQuestions || (focus !== null && n.kind === "question"));
    };
    if (!focus) return new Set([...all.byId.keys()].filter(kindOk));
    const out = new Set<string>([focus]);
    const f = all.byId.get(focus)!;
    for (const n of neighbors(focus)) out.add(n);
    // A topic shows its knowledge items together with their questions.
    if (f.kind === "topic") for (const k of [...out]) if (all.byId.get(k)?.kind === "knowledge") for (const q of neighbors(k)) if (all.byId.get(q)?.kind === "question") out.add(q);
    return new Set([...out].filter((id) => id === focus || kindOk(id)));
  }, [all, focus, neighbors, showTags, showQuestions]);

  const requestDraw = useCallback(() => {
    dirty.current = true;
  }, []);

  const fit = useCallback((ids: Iterable<string>, animate = true, maxK = 2.2) => {
    const pts = [...ids].map((id) => all.byId.get(id)).filter((n): n is SimNode => !!n && n.x !== undefined);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x!);
    const ys = pts.map((p) => p.y!);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const { w, h } = size.current;
    // Leave room for the side panel on wide screens when something is selected.
    const pw = selectedRef.current && w >= 640 ? w - 340 : w;
    const k = Math.min(maxK, Math.max(0.15, Math.min(pw / (x1 - x0 + 160), h / (y1 - y0 + 160))));
    const to = { k, x: pw / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
    if (!animate || reducedMotion()) {
      view.current = to;
      flight.current = null;
    } else flight.current = { from: { ...view.current }, to, start: performance.now(), ms: 800 };
    dirty.current = true;
  }, [all]);

  const flyTo = useCallback((id: string, k = 1.8) => {
    const n = all.byId.get(id);
    if (!n || n.x === undefined) return;
    const { w, h } = size.current;
    // Keep the node clear of the side panel on wide screens.
    const cx = w >= 640 ? (w - 340) / 2 : w / 2;
    const cy = w >= 640 ? h / 2 : h * 0.3;
    const to = { k, x: cx - n.x * k, y: cy - n.y! * k };
    if (reducedMotion()) view.current = to;
    else flight.current = { from: { ...view.current }, to, start: performance.now(), ms: 750 };
    dirty.current = true;
  }, [all]);

  const zoomBy = useCallback((f: number) => {
    const { w, h } = size.current;
    const v = view.current;
    const k = Math.min(6, Math.max(0.1, v.k * f));
    const to = { k, x: w / 2 - ((w / 2 - v.x) / v.k) * k, y: h / 2 - ((h / 2 - v.y) / v.k) * k };
    flight.current = reducedMotion() ? null : { from: { ...v }, to, start: performance.now(), ms: 280 };
    if (reducedMotion()) view.current = to;
    requestDraw();
  }, [requestDraw]);

  // The layout runs off the main thread; its positions land on the visible nodes.
  useEffect(() => {
    const client = startLayout((u) => {
      if (u.gen !== gen.current) return;
      const { nodes } = visibleRef.current;
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].x = u.positions[i * 2];
        nodes[i].y = u.positions[i * 2 + 1];
      }
      grid.current.stale = true;
      dirty.current = true;
    });
    layout.current = client;
    return () => {
      client.close();
      layout.current = null;
    };
  }, []);

  // (Re)start the layout for the visible set.
  useEffect(() => {
    const nodes = [...visibleIds].map((id) => all.byId.get(id)!);
    const now = performance.now();
    const anchor = focus ? all.byId.get(focus) : null;
    nodes.forEach((n, i) => {
      if (n.x === undefined) {
        // Newcomers start next to a visible neighbour (or the centre) and grow in.
        const near = [...neighbors(n.id)].map((id) => all.byId.get(id)!).find((m) => m.x !== undefined) ?? anchor;
        const a = Math.random() * Math.PI * 2;
        const d = 20 + Math.random() * 40;
        n.x = (near?.x ?? 0) + Math.cos(a) * d;
        n.y = (near?.y ?? 0) + Math.sin(a) * d;
        n.born = nodes.length > LARGE_GRAPH ? 0 : now + Math.min(i, 300) * 4;
      }
    });
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    const links: SimLink[] = all.links
      .filter((l) => index.has(l.source) && index.has(l.target))
      .map((l, i) => ({ source: all.byId.get(l.source)!, target: all.byId.get(l.target)!, kind: l.kind, phase: (i * 0.137) % 1 }));
    const byTerr = new Map<number, Territory>();
    for (const n of nodes) {
      if (n.terr < 0 || n.kind === "tag") continue;
      let t = byTerr.get(n.terr);
      if (!t) byTerr.set(n.terr, (t = { i: n.terr, root: all.roots[n.terr], members: [], shape: [] }));
      t.members.push(n);
      if (n.kind !== "question") t.shape.push(n);
    }
    // Large territories first, so small ones stay visible on top of them.
    const terrs = [...byTerr.values()].sort((a, b) => b.members.length - a.members.length);
    visibleRef.current = { nodes, links, index, terrs };
    grid.current.stale = true;
    gen.current++;
    layout.current?.send({
      type: "init",
      gen: gen.current,
      nodes: nodes.map((n) => ({ kind: n.kind, r: n.r, x: n.x!, y: n.y!, fx: n.fx ?? null, fy: n.fy ?? null })),
      links: links.map((l) => ({ s: index.get(l.source.id)!, t: index.get(l.target.id)!, kind: l.kind })),
      anchor: anchor ? index.get(anchor.id)! : null,
      alpha: focus ? 0.7 : 1,
      reduced: !!reducedMotion(),
    });
    dirty.current = true;
    // Frame the result once the layout has mostly settled.
    const t = setTimeout(() => fit(visibleIds, true, focus ? 2.4 : 1.4), focus ? 650 : nodes.length > LARGE_GRAPH ? 1400 : 900);
    return () => clearTimeout(t);
  }, [all, visibleIds, focus, neighbors, fit]);

  useEffect(() => {
    selectedRef.current = selected;
    dirty.current = true;
  }, [selected]);

  // Theme: colours come from the CSS tokens and follow light/dark changes.
  useEffect(() => {
    const update = () => {
      const pal = readPalette();
      palette.current = pal;
      terrInk.current = all.roots.map((t, i) => territoryInk(t.color, i, pal.dark));
      dirty.current = true;
    };
    update();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => {
      mq.removeEventListener("change", update);
      mo.disconnect();
    };
  }, [all]);

  // Canvas size follows the container.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      const first = size.current.w === 800 && size.current.h === 600;
      size.current = { w: r.width, h: r.height };
      if (first) view.current = { x: r.width / 2, y: r.height / 2, k: 0.8 };
      dirty.current = true;
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Render loop.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const measure = textMeasurer(ctx);
    const placer = new LabelPlacer();
    const fades = labelFade.current;
    // Territories are painted at a quarter of the resolution with a blur, then scaled up: soft
    // watercolour edges for the price of a thumbnail.
    const shapes = document.createElement("canvas");
    const sctx = shapes.getContext("2d")!;
    const wash = document.createElement("canvas");
    const wctx = wash.getContext("2d")!;
    const canFilter = "filter" in wctx;
    // While only the layout moves the wash is repainted at most every 120 ms (250 ms on a large
    // graph): its blur is the most expensive thing on the map.
    let washKey = "";
    let washAt = 0;
    const spacing = "letterSpacing" in ctx;
    // The finished picture, kept while only the particles on the lit links move: those frames
    // copy it back and draw the particles on top instead of repainting thousands of marks.
    const scene = document.createElement("canvas");
    const scx = scene.getContext("2d")!;
    let sceneOk = false;
    // Particles flow along at most this many lit links (a hub with a thousand links would
    // otherwise draw two thousand of them every frame, and they would read as noise).
    const FLOW_MAX = 90;
    let flow: { pts: [number, number, number, number, number][]; ink: string; size: number; bend: number } | null = null;
    const drawFlow = (now: number, dpr: number) => {
      if (!flow || !flow.pts.length) return;
      const { x, y, k } = view.current;
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
      // Particles batched in four steps of opacity (they fade in and out along their link).
      const steps = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
      for (const [ax, ay, bx, by, phase] of flow.pts) {
        for (let i = 0; i < 2; i++) {
          const p = (now / 1600 + phase + i / 2) % 1;
          const pt = arcPoint(ax, ay, bx, by, p, flow.bend);
          const step = Math.min(3, Math.floor(Math.sin(p * Math.PI) * 4));
          steps[step].moveTo(pt.x + flow.size, pt.y);
          steps[step].arc(pt.x, pt.y, flow.size, 0, TAU);
        }
      }
      ctx.fillStyle = flow.ink;
      steps.forEach((path, i) => {
        ctx.globalAlpha = 0.9 * ((i + 0.5) / 4);
        ctx.fill(path);
      });
      ctx.globalAlpha = 1;
    };
    let raf = 0;
    let settling = false;
    const motion = !reducedMotion();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const f = flight.current;
      if (f) {
        const p = Math.min(1, (now - f.start) / f.ms);
        const e = ease(p);
        view.current = { x: f.from.x + (f.to.x - f.from.x) * e, y: f.from.y + (f.to.y - f.from.y) * e, k: f.from.k + (f.to.k - f.from.k) * e };
        if (p >= 1) flight.current = null;
        dirty.current = true;
      }
      const pal = palette.current;
      const { nodes, links, terrs } = visibleRef.current;
      const large = nodes.length > LARGE_GRAPH;
      const active = hoverRef.current?.id ?? selectedRef.current;
      const growing = !large && nodes.some((n) => now - n.born < 500);
      if (!dirty.current && !growing && !settling && !(active && motion)) return;
      const dpr = window.devicePixelRatio || 1;
      // Only the particles move: put the kept picture back and draw them on top.
      if (!dirty.current && !growing && !settling && sceneOk && flow) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(scene, 0, 0);
        drawFlow(now, dpr);
        return;
      }
      // Nothing but the particles asked for this frame: the picture is at rest and worth keeping.
      // (While the layout or the camera moves every frame is new: copying it would only force the
      // canvas to finish drawing at once, on the main thread.)
      const atRest = !dirty.current && !growing && !settling;
      dirty.current = false;
      sceneOk = false;
      flow = null;
      if (!pal) return;
      const { x, y, k } = view.current;
      const { w, h } = size.current;
      const inks = terrInk.current;
      const inkOf = (n: SimNode) => (n.terr >= 0 && inks[n.terr]) || pal[n.kind];
      // While replaying, the ratings (and mastery) of that day; a past day has nothing due.
      const replay = replayRef.current;
      const ratingNow = (n: GraphNode) => (replay ? (replay.rating.get(n.id) ?? null) : (n.rating ?? null));
      const questionInk = (n: GraphNode) => ratingInk(pal, ratingNow(n), !replay && !!n.due);
      const masteryNow = replay ? replay.mastery : all.mastery;
      const m = markScale(k);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // The ground: a fine dot grid in world space, so it pans and zooms with the map.
      let gs = 28 * k;
      while (gs < 16) gs *= 2;
      while (gs > 48) gs /= 2;
      const dots = new Path2D();
      for (let gx = ((x % gs) + gs) % gs; gx < w; gx += gs) for (let gy = ((y % gs) + gs) % gs; gy < h; gy += gs) dots.rect(gx - 0.6, gy - 0.6, 1.2, 1.2);
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = pal.line;
      ctx.fill(dots);

      const lit = active ? new Set([active, ...(all.adj.get(active) ?? [])]) : null;
      const isLit = (n: SimNode) => !lit || lit.has(n.id);
      const activeNode = active ? all.byId.get(active) : undefined;
      const litTerr = activeNode?.terr ?? -1;
      // Inside a drill-down everything on screen belongs together, so dim less.
      const dim = focus ? 0.32 : 0.1;

      // Only what is on screen is drawn (world-space viewport with a margin).
      const pad = 40 / k;
      const [vx0, vy0, vx1, vy1] = [-x / k - pad, -y / k - pad, (w - x) / k + pad, (h - y) / k + pad];
      const onScreen = (n: SimNode) => n.x! >= vx0 && n.x! <= vx1 && n.y! >= vy0 && n.y! <= vy1;

      // Territories: the members' discs at a quarter of the resolution, blurred once.
      const S = 0.25;
      const tw = Math.max(1, Math.ceil(w * S));
      const th = Math.max(1, Math.ceil(h * S));
      const key = `${x}|${y}|${k}|${w}|${h}|${lit ? litTerr : -2}|${inks.join()}|${replay?.day ?? -1}`;
      if (key !== washKey || now - washAt > (large ? 250 : 120)) {
        washKey = key;
        washAt = now;
        for (const c of [shapes, wash]) if (c.width !== tw || c.height !== th) [c.width, c.height] = [tw, th];
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, tw, th);
        sctx.setTransform(S * k, 0, 0, S * k, S * x, S * y);
        const reach = 80;
        for (const t of terrs) {
          const p = new Path2D();
          let any = false;
          for (const n of t.shape) {
            if (n.x! < vx0 - reach || n.x! > vx1 + reach || n.y! < vy0 - reach || n.y! > vy1 + reach) continue;
            const R = n.kind === "topic" ? 76 : 54;
            // Squares fill much faster than circles and look the same once blurred.
            if (large) p.rect(n.x! - R * 0.85, n.y! - R * 0.85, R * 1.7, R * 1.7);
            else {
              p.moveTo(n.x! + R, n.y!);
              p.arc(n.x!, n.y!, R, 0, TAU);
            }
            any = true;
          }
          if (!any) continue;
          // A territory is as lush as its questions are known: a well-known one in full colour,
          // a barely studied one pale (熟悉 counts fully, 模糊 half).
          let known = 0;
          let questions = 0;
          for (const n of t.members) {
            if (n.kind !== "question") continue;
            questions++;
            const r = ratingNow(n);
            known += r === "good" ? 1 : r === "hard" ? 0.5 : 0;
          }
          const lush = questions ? 0.22 + 0.78 * (known / questions) : 0.6;
          sctx.globalAlpha = (lit && t.i !== litTerr ? 0.4 : 1) * lush;
          sctx.fillStyle = inks[t.i] ?? pal.topic;
          sctx.fill(p);
        }
        wctx.clearRect(0, 0, tw, th);
        if (canFilter) wctx.filter = `blur(${Math.round(Math.max(2, Math.min(6, 26 * k * S)))}px)`;
        wctx.drawImage(shapes, 0, 0);
        if (canFilter) wctx.filter = "none";
      }
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = pal.dark ? 0.15 : 0.11;
      ctx.drawImage(wash, 0, 0, tw / S, th / S);

      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);

      // Links: gentle arcs, tinted by the territory they run inside; one path per style (thousands
      // of separate strokes are slow), lit links on top with particles flowing outwards.
      ctx.lineCap = "round";
      const neutral = new Path2D();
      const dashed = new Path2D();
      const inside = new Map<number, Path2D>();
      const litLinks: SimLink[] = [];
      for (const l of links) {
        const s = l.source as SimNode;
        const t = l.target as SimNode;
        if (!onScreen(s) && !onScreen(t)) continue;
        if (lit && (s.id === active || t.id === active)) {
          litLinks.push(l);
          continue;
        }
        let path: Path2D;
        if (l.kind === "tagged" || l.kind === "mentions") path = dashed;
        else if (s.terr >= 0 && s.terr === t.terr) path = inside.get(s.terr) ?? (inside.set(s.terr, new Path2D()), inside.get(s.terr)!);
        else path = neutral;
        if (large) {
          path.moveTo(s.x!, s.y!);
          path.lineTo(t.x!, t.y!);
        } else addArc(path, s.x!, s.y!, t.x!, t.y!);
      }
      const hair = 1 / Math.max(0.6, k);
      ctx.lineWidth = hair;
      ctx.globalAlpha = lit ? 0.05 : 0.5;
      ctx.strokeStyle = pal.line;
      ctx.stroke(neutral);
      ctx.globalAlpha = lit ? 0.05 : 0.34;
      for (const [i, path] of inside) {
        ctx.strokeStyle = inks[i] ?? pal.line;
        ctx.stroke(path);
      }
      ctx.strokeStyle = pal.line;
      ctx.globalAlpha = lit ? 0.05 : 0.45;
      ctx.lineWidth = 0.7 / Math.max(0.6, k);
      // Dashes are costly on thousands of segments: large graphs draw them as faint solid lines.
      if (!large) ctx.setLineDash([3 / k, 3 / k]);
      else ctx.globalAlpha *= 0.6;
      ctx.stroke(dashed);
      ctx.setLineDash([]);
      // Lit links: all from the active node, so one path in its colour.
      if (litLinks.length && activeNode) {
        const ink = activeNode.kind === "question" ? questionInk(activeNode) : inkOf(activeNode);
        const path = new Path2D();
        const pts: [number, number, number, number, number][] = [];
        // An even spread of the links on screen carries particles, never more than FLOW_MAX.
        const stride = Math.max(1, Math.ceil(litLinks.length / FLOW_MAX));
        // A hub's fan of hundreds of links reads the same straight, and costs far less to draw.
        const straight = litLinks.length > 300;
        litLinks.forEach((l, i) => {
          const [a, b] = (l.source as SimNode).id === active ? [l.source as SimNode, l.target as SimNode] : [l.target as SimNode, l.source as SimNode];
          if (straight) {
            path.moveTo(a.x!, a.y!);
            path.lineTo(b.x!, b.y!);
          } else addArc(path, a.x!, a.y!, b.x!, b.y!);
          if (motion && i % stride === 0) pts.push([a.x!, a.y!, b.x!, b.y!, l.phase]);
        });
        ctx.globalAlpha = litLinks.length > 200 ? 0.55 : 0.85;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6 / Math.max(0.6, k);
        ctx.stroke(path);
        if (motion) flow = { pts, ink, size: 2 / Math.max(0.7, k), bend: straight ? 0 : 0.12 };
      }

      // Nodes, batched by look (colour, emphasis); the active / focused node last, with a glow.
      // Batches keyed by colour, then by alpha (and width): no string building per node.
      type Batch = { color: string; alpha: number; width: number; path: Path2D };
      const fills: Batch[] = [];
      const strokes: Batch[] = [];
      const index = new Map<string, Map<number, Batch>>();
      const batch = (list: Batch[], color: string, alpha: number, width: number) => {
        let byColor = index.get(color);
        if (!byColor) index.set(color, (byColor = new Map()));
        const key = width * 1000 + alpha;
        let b = byColor.get(key);
        if (!b) {
          byColor.set(key, (b = { color, alpha, width, path: new Path2D() }));
          list.push(b);
        }
        return b.path;
      };
      const fillOf = (color: string, alpha: number) => batch(fills, color, alpha, -1);
      const strokeOf = (color: string, alpha: number, width: number) => batch(strokes, color, alpha, Math.round(width * 100) / 100);
      const outline = new Path2D();
      const outlineDim = new Path2D();
      const special: SimNode[] = [];
      const ringBudget = large ? 150 : 800;
      const ringAt = large ? 7 : 4.5;
      let rings = 0;
      for (const n of nodes) {
        if (!onScreen(n)) continue;
        if (n.id === active || n.id === focus) {
          special.push(n);
          continue;
        }
        const g = Math.min(1, Math.max(0, (now - n.born) / 450));
        const r = n.r * m * (g < 1 ? 1 - Math.pow(1 - g, 3) : 1);
        if (r <= 0) continue;
        const on = isLit(n);
        const a = on ? 1 : dim;
        const ink = inkOf(n);
        const tiny = r * k < 2.5;
        if (n.kind === "topic") {
          addShape(fillOf(ink, a), n, r);
          addShape(on ? outline : outlineDim, n, r);
          const halo = strokeOf(ink, a * 0.4, 1.2 / Math.max(0.8, k));
          halo.moveTo(n.x! + r + 4 * m, n.y!);
          halo.arc(n.x!, n.y!, r + 4 * m, 0, TAU);
        } else if (n.kind === "knowledge") {
          // Close enough to read: a ring whose arcs show how well its questions are known.
          if (r * k >= ringAt && rings < ringBudget) {
            rings++;
            addShape(fillOf(pal.surface, a), n, r);
            const width = Math.max(1.6, r * 0.32);
            const track = strokeOf(ink, a * 0.28, width);
            track.moveTo(n.x! + r - width / 2, n.y!);
            track.arc(n.x!, n.y!, r - width / 2, 0, TAU);
            const m = masteryNow.get(n.id);
            const total = m ? masteryTotal(m) : 0;
            if (m && total) {
              let start = -Math.PI / 2;
              for (const [count, color] of [[m.good, pal.good], [m.hard, pal.hard], [m.again, pal.again]] as const) {
                if (!count) continue;
                const end = start + (count / total) * TAU;
                const arc = strokeOf(color, a, width);
                arc.moveTo(n.x! + Math.cos(start) * (r - width / 2), n.y! + Math.sin(start) * (r - width / 2));
                arc.arc(n.x!, n.y!, r - width / 2, start, end);
                start = end;
              }
            }
            const core = fillOf(ink, a);
            core.moveTo(n.x! + r * 0.34, n.y!);
            core.arc(n.x!, n.y!, r * 0.34, 0, TAU);
          } else {
            addShape(fillOf(ink, a), n, r, tiny);
            if (!large && !tiny) addShape(on ? outline : outlineDim, n, r);
          }
        } else if (n.kind === "tag") {
          addShape(fillOf(pal.surface, a), n, r);
          addShape(strokeOf(pal.tag, a, 1.3 / Math.max(0.8, k)), n, r);
        } else {
          const rating = ratingNow(n);
          const fill = fillOf(questionInk(n), rating ? a : a * 0.55);
          // Close enough to see: a plant (pine, sprout or seed); smaller, a plain mark.
          if (r * k >= 4 && !large) addPlant(fill, n.x!, n.y!, r * 1.15, rating);
          else addShape(fill, n, r, tiny);
          if (n.wrong && !tiny && !replay) addShape(strokeOf(pal.again, a, 1.3 / Math.max(0.8, k)), n, r + 2.2 * m);
        }
      }
      for (const b of fills) {
        ctx.globalAlpha = b.alpha;
        ctx.fillStyle = b.color;
        ctx.fill(b.path);
      }
      // A surface ring separates overlapping marks.
      ctx.strokeStyle = pal.surface;
      ctx.lineWidth = 1.5 / Math.max(0.8, k);
      ctx.globalAlpha = 1;
      ctx.stroke(outline);
      ctx.globalAlpha = dim;
      ctx.stroke(outlineDim);
      for (const b of strokes) {
        ctx.globalAlpha = b.alpha;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width;
        ctx.stroke(b.path);
      }
      for (const n of special) {
        const r = n.r * m * (n.id === active ? 1.25 : 1);
        const ink = n.kind === "question" ? questionInk(n) : inkOf(n);
        const path = new Path2D();
        addShape(path, n, r);
        ctx.globalAlpha = 1;
        ctx.shadowColor = ink;
        ctx.shadowBlur = 18;
        ctx.fillStyle = ink;
        ctx.fill(path);
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.5 / Math.max(0.8, k);
        ctx.strokeStyle = pal.surface;
        ctx.stroke(path);
        // The selected node carries a second, quiet orbit.
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.2 / Math.max(0.8, k);
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, r + 5 * m, 0, TAU);
        ctx.stroke();
      }

      // Labels, in screen space at a constant size. What may be named grows with the zoom
      // (semantic zoom); candidates are placed in order of importance and one that would overlap
      // a name already placed is left out, so the map never turns into a wall of text.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      placer.reset();
      // Names never hide under the controls laid over the map.
      const cr = canvas.getBoundingClientRect();
      for (const el of wrapRef.current?.querySelectorAll<HTMLElement>("[data-map-ui]") ?? []) {
        const r = el.getBoundingClientRect();
        placer.add(r.left - cr.left - 4, r.top - cr.top - 4, r.right - cr.left + 4, r.bottom - cr.top + 4);
      }
      const overview = !focus && !lit ? clamp01((1.05 - k) / 0.45) : 0;
      const cands: { n: SimNode; pri: number }[] = [];
      for (const n of nodes) {
        if (!onScreen(n) || now - n.born < 300) continue;
        const sx = n.x! * k + x;
        const sy = n.y! * k + y;
        // Marks of topics (and the active node) keep names off them.
        if (n.kind === "topic" || n.id === active) {
          const sr = n.r * m * k * (n.id === active ? 1.25 : 1) + 3;
          if (sr > 5) placer.add(sx - sr, sy - sr, sx + sr, sy + sr);
        }
        let pri: number;
        if (n.id === active) pri = 4e9;
        else if (n.id === focus) pri = 3e9;
        else if (lit) {
          if (!lit.has(n.id)) continue;
          // Around a hub with many links, its questions are named only once zoomed in.
          if (n.kind === "question" && lit.size > 120 && k < 1.4) continue;
          pri = 2e9 - ["topic", "knowledge", "tag", "question"].indexOf(n.kind) * 1e7 + n.weight;
        } else if (n.kind === "topic") pri = 1e9 + n.weight * 10 + (n.terr >= 0 && all.roots[n.terr] === n ? 1e8 : 0);
        else if (n.kind === "knowledge") {
          if (!(k > 0.8 || focus)) continue;
          pri = 1e8 + n.weight;
        } else if (n.kind === "tag") {
          if (!(k > 1.5)) continue;
          pri = 1e7 + n.weight;
        } else {
          if (!(k > 2.2 || (focus && k > 1.3))) continue;
          pri = n.wrong ? 2e6 : 1e6;
        }
        cands.push({ n, pri });
      }
      cands.sort((a, b) => b.pri - a.pri);
      const limit = large ? 160 : 360;
      const placed: { n: SimNode; text: string; font: string; cx: number; cy: number; tw: number; fs: number; map: boolean }[] = [];
      let tries = 0;
      // The hover card names a hovered node; only the selected one carries its name as a pill.
      const hovered = hoverRef.current?.id;
      for (const { n } of cands) {
        if (placed.length >= limit || ++tries > 900) break;
        if (n.id === hovered && n.id !== selectedRef.current) continue;
        const isActive = n.id === active;
        const root = n.terr >= 0 && all.roots[n.terr] === n;
        // On the overview the names of territories are set large, like regions on a map.
        const map = root && overview > 0.5 && !isActive;
        // Many territories share the overview: their names get smaller so the map stays calm.
        const mapMax = terrs.length > 12 ? 15 : 22;
        const fs = map ? Math.round(Math.min(mapMax, 15 + Math.sqrt(n.weight) * 0.7)) : n.kind === "topic" ? 13 : n.kind === "knowledge" ? 12 : 11;
        const font = map ? `600 ${fs}px ${pal.serif}` : `${n.kind === "topic" || isActive ? 600 : 400} ${fs}px ${pal.sans}`;
        const text = clip(n.label, isActive ? 30 : map ? 12 : n.kind === "question" ? 16 : 14);
        const tw = measure(font, text) + (map && spacing ? text.length * fs * 0.06 : 0);
        const sx = n.x! * k + x;
        const sy = n.y! * k + y;
        const sr = n.r * m * k * (isActive ? 1.25 : 1);
        const bh = fs * 1.35 + (isActive ? 8 : 0);
        const bw = tw + (isActive ? 16 : 4);
        // Below the mark, else to its right, above, or to its left.
        const spots: [number, number][] = [
          [sx, sy + sr + 4 + bh / 2],
          [sx + sr + 6 + bw / 2, sy],
          [sx, sy - sr - 4 - bh / 2],
          [sx - sr - 6 - bw / 2, sy],
        ];
        for (const [cx, cy] of spots) {
          const box = [cx - bw / 2 - 2, cy - bh / 2 - 1, cx + bw / 2 + 2, cy + bh / 2 + 1] as const;
          if (box[2] < 0 || box[0] > w || box[3] < 0 || box[1] > h) continue;
          if (!isActive && !placer.fits(...box)) continue;
          placer.add(...box);
          placed.push({ n, text, font, cx, cy, tw, fs, map });
          break;
        }
      }
      // Names fade in when they get room; one that loses its room goes at once (no overlaps).
      settling = false;
      const shown = new Set(placed.map((p) => p.n.id));
      for (const id of fades.keys()) if (!shown.has(id)) fades.delete(id);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const p of placed) {
        const prev = fades.get(p.n.id) ?? 0;
        const a = motion ? Math.min(1, prev + 0.16) : 1;
        if (a < 1) settling = true;
        fades.set(p.n.id, a);
        const isActive = p.n.id === active;
        ctx.font = p.font;
        if (spacing) ctx.letterSpacing = p.map ? `${(p.fs * 0.06).toFixed(1)}px` : "0px";
        if (isActive) {
          const bw = p.tw + 16;
          const bh = p.fs * 1.35 + 8;
          ctx.globalAlpha = a;
          ctx.shadowColor = "rgb(20 40 30 / 0.18)";
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 4;
          ctx.fillStyle = pal.surface;
          ctx.beginPath();
          ctx.roundRect(p.cx - bw / 2, p.cy - bh / 2, bw, bh, bh / 2);
          ctx.fill();
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.globalAlpha = a * 0.5;
          ctx.strokeStyle = p.n.kind === "question" ? questionInk(p.n) : inkOf(p.n);
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = a;
          ctx.fillStyle = pal.ink;
          ctx.fillText(p.text, p.cx, p.cy + 0.5);
          continue;
        }
        ctx.globalAlpha = a * (p.map ? 0.25 + 0.75 * overview : 1);
        ctx.strokeStyle = pal.paper;
        ctx.lineWidth = p.map ? 4 : 3.5;
        ctx.strokeText(p.text, p.cx, p.cy);
        ctx.fillStyle = p.map ? inkOf(p.n) : p.n.kind === "topic" ? pal.ink : p.n.kind === "knowledge" ? pal.ink2 : p.n.kind === "tag" ? pal.tag : pal.ink3;
        ctx.fillText(p.text, p.cx, p.cy);
      }
      if (spacing) ctx.letterSpacing = "0px";
      ctx.globalAlpha = 1;
      if (flow && atRest) {
        if (scene.width !== canvas.width || scene.height !== canvas.height) [scene.width, scene.height] = [canvas.width, canvas.height];
        scx.clearRect(0, 0, scene.width, scene.height);
        scx.drawImage(canvas, 0, 0);
        sceneOk = true;
      }
      if (flow) drawFlow(now, dpr);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [all, focus]);

  // Pointer interaction: pan, wheel / pinch zoom, node drag, hover and click.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { node: SimNode | null; startX: number; startY: number; moved: boolean; vx: number; vy: number } | null = null;
    let pinch: { dist: number; k: number; cx: number; cy: number; vx: number; vy: number } | null = null;
    let lastTap = 0;
    const hoverNode = { current: null as SimNode | null };

    const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toWorld = (p: { x: number; y: number }) => ({ x: (p.x - view.current.x) / view.current.k, y: (p.y - view.current.y) / view.current.k });
    const hit = (p: { x: number; y: number }) => {
      const w = toWorld(p);
      let best: SimNode | null = null;
      let bestD = Infinity;
      const slop = 6 / view.current.k;
      const ms = markScale(view.current.k);
      const g = grid.current;
      // Rebuilt at most every 100 ms while the layout moves.
      if (g.stale && performance.now() - g.at > 100) {
        const nodes = visibleRef.current.nodes;
        Object.assign(g, { cells: buildGrid(nodes), maxR: nodes.reduce((m, n) => Math.max(m, n.r), 0), at: performance.now(), stale: false });
      }
      const reach = Math.ceil((g.maxR * ms * 1.25 + slop) / CELL);
      const cx = Math.floor(w.x / CELL);
      const cy = Math.floor(w.y / CELL);
      for (let i = cx - reach; i <= cx + reach; i++) {
        for (let j = cy - reach; j <= cy + reach; j++) {
          for (const n of g.cells.get(`${i}:${j}`) ?? []) {
            const d = Math.hypot(n.x! - w.x, n.y! - w.y);
            if (d < n.r * ms + slop && d < bestD) [best, bestD] = [n, d];
          }
        }
      }
      return best;
    };
    const zoomAt = (p: { x: number; y: number }, k: number) => {
      const v = view.current;
      const nk = Math.min(6, Math.max(0.1, k));
      view.current = { k: nk, x: p.x - ((p.x - v.x) / v.k) * nk, y: p.y - ((p.y - v.y) / v.k) * nk };
      flight.current = null;
      dirty.current = true;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(local(e), view.current.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), k: view.current.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: view.current.x, vy: view.current.y };
        drag = null;
        return;
      }
      const node = hit(p);
      drag = { node, startX: p.x, startY: p.y, moved: false, vx: view.current.x, vy: view.current.y };
      flight.current = null;
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        view.current = { ...view.current, x: pinch.vx, y: pinch.vy, k: pinch.k };
        zoomAt({ x: pinch.cx, y: pinch.cy }, (pinch.k * d) / pinch.dist);
        return;
      }
      if (drag) {
        const dx = p.x - drag.startX;
        const dy = p.y - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
        if (!drag.moved) return;
        if (drag.node) {
          const w = toWorld(p);
          // Follow the pointer at once; the layout catches up around it.
          drag.node.x = drag.node.fx = w.x;
          drag.node.y = drag.node.fy = w.y;
          const index = visibleRef.current.index.get(drag.node.id);
          if (index !== undefined) layout.current?.send({ type: "pin", gen: gen.current, index, x: w.x, y: w.y });
        } else {
          view.current = { ...view.current, x: drag.vx + dx, y: drag.vy + dy };
        }
        dirty.current = true;
        return;
      }
      if (e.pointerType === "mouse") {
        const n = hit(p);
        if (n !== hoverRef.current) {
          hoverRef.current = n;
          canvas.style.cursor = n ? "pointer" : "grab";
          dirty.current = true;
        }
        const x = Math.min(p.x + 14, size.current.w - 270);
        const y = p.y + 14;
        // Re-render only when the hovered node changes; otherwise just move the card.
        if (n !== hoverNode.current) {
          hoverNode.current = n;
          setHover(n ? { node: n, x, y } : null);
        } else if (n && tooltipRef.current) {
          tooltipRef.current.style.left = `${x}px`;
          tooltipRef.current.style.top = `${y}px`;
        }
      }
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pinch) {
        if (pointers.size < 2) pinch = null;
        return;
      }
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.node && d.moved) {
        // Keep pinned topics where the user put them; others float again.
        const keep = d.node.kind === "topic" || d.node.id === focus;
        if (!keep) d.node.fx = d.node.fy = null;
        const index = visibleRef.current.index.get(d.node.id);
        if (index !== undefined) layout.current?.send({ type: "release", gen: gen.current, index, keep });
        return;
      }
      if (d.moved) return;
      const now = performance.now();
      const dbl = now - lastTap < 320;
      lastTap = now;
      if (d.node) {
        setSelected(d.node.id);
        if (dbl && d.node.kind !== "question") setPath((p) => (p.at(-1) === d.node!.id ? p : [...p, d.node!.id]));
      } else setSelected(null);
    };
    const onLeave = () => {
      hoverRef.current = null;
      hoverNode.current = null;
      setHover(null);
      dirty.current = true;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [focus]);

  // Esc: clear the selection, then go up one level.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement).closest("input")) return;
      if (selected) setSelected(null);
      else if (path.length) setPath((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, path]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return data.nodes.filter((n) => n.label.toLowerCase().includes(q)).slice(0, 8);
  }, [query, data.nodes]);

  const goTo = (id: string) => {
    const n = all.byId.get(id)!;
    setQuery("");
    setSelected(id);
    if (!visibleIds.has(id)) {
      // Drill into the item (or the knowledge item / topic a question belongs to).
      const parent = n.kind === "question" ? [...neighbors(id)].find((m) => all.byId.get(m)?.kind !== "tag") : id;
      if (parent) setPath([parent]);
    } else setTimeout(() => flyTo(id), 0);
  };

  const counts = useMemo(() => {
    const c: Record<GraphNodeKind, number> = { topic: 0, knowledge: 0, tag: 0, question: 0 };
    for (const n of data.nodes) c[n.kind]++;
    return c;
  }, [data.nodes]);

  const sel = selected ? all.byId.get(selected) : null;
  const selNeighbors = sel ? [...neighbors(sel.id)].map((id) => all.byId.get(id)!).sort((a, b) => ["topic", "knowledge", "tag", "question"].indexOf(a.kind) - ["topic", "knowledge", "tag", "question"].indexOf(b.kind)) : [];

  const toggleFullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else el.requestFullscreen?.();
  };

  if (listView) return <GraphList data={data} onBack={() => setListView(false)} />;

  return (
    <div ref={wrapRef} className="relative overflow-hidden rounded-card border border-line bg-surface-2 shadow-soft [&:fullscreen]:rounded-none">
      <canvas
        ref={canvasRef}
        className="relative block h-[calc(100dvh-14.5rem)] min-h-[380px] sm:h-[calc(100dvh-15rem)] sm:min-h-[420px] w-full cursor-grab touch-none [:fullscreen_&]:h-dvh"
        role="img"
        aria-label={`知识图谱：${counts.topic} 个专题、${counts.knowledge} 个知识点、${counts.tag} 个标签、${counts.question} 道题目。可切换到列表视图浏览。`}
      />
      {/* Light falls from the top and the edges recede, so the map reads as a surface with depth. */}
      <div
        className="pointer-events-none absolute inset-0 [background:radial-gradient(140%_120%_at_50%_30%,transparent_62%,color-mix(in_oklab,var(--paper-2)_45%,transparent)_100%)]"
        aria-hidden="true"
      />

      {/* Top bar: breadcrumb + search */}
      <div className="absolute inset-x-3 top-3 flex items-start gap-2">
        <nav aria-label="层级" data-map-ui className="flex min-w-0 flex-1 flex-wrap sm:flex-none items-center gap-1 rounded-2xl border border-line bg-surface/95 px-2 py-1.5 text-sm shadow-soft">
          <button type="button" onClick={() => setPath([])} className={clsx("inline-flex h-8 items-center gap-1.5 rounded-lg px-2", !path.length ? "font-semibold text-ink" : "text-ink-3 hover:text-ink")}>
            <Network className="size-4" aria-hidden="true" />
            全部
          </button>
          {path.map((id, i) => {
            const n = all.byId.get(id)!;
            const Icon = KIND_ICON[n.kind];
            return (
              <span key={id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setPath(path.slice(0, i + 1))}
                  className={clsx("inline-flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-2", i === path.length - 1 ? "font-semibold text-ink" : "text-ink-3 hover:text-ink")}
                >
                  <Icon className="size-3.5 shrink-0" style={{ color: `var(--graph-${n.kind})` }} aria-hidden="true" />
                  <span className="max-w-40 truncate">{n.label}</span>
                </button>
              </span>
            );
          })}
        </nav>
        <div className="relative w-36 shrink-0 sm:ml-auto sm:w-64" data-map-ui>
          <SearchField
            value={query}
            onValueChange={setQuery}
            onKeyDown={(e) => e.key === "Enter" && results[0] && goTo(results[0].id)}
            placeholder="搜索"
            aria-label="搜索节点"
            inputClassName="rounded-2xl text-sm"
          />
          {results.length > 0 && (
            <ul className="absolute top-12 right-0 z-10 w-64 max-w-[calc(100vw-3rem)] overflow-hidden rounded-2xl border border-line bg-surface shadow-float animate-reveal" role="listbox">
              {results.map((n) => {
                const Icon = KIND_ICON[n.kind];
                return (
                  <li key={n.id}>
                    <button type="button" onClick={() => goTo(n.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface-2">
                      <Icon className="size-4 shrink-0" style={{ color: `var(--graph-${n.kind})` }} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{n.label}</span>
                      <span className="text-xs text-ink-3">{KIND_LABEL[n.kind]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom-left: legend and filters */}
      <div data-map-ui className={clsx("absolute bottom-3 left-3 max-w-[calc(100%-5rem)] flex-wrap items-center gap-x-1 gap-y-0.5 rounded-2xl border border-line bg-surface/95 px-2 py-1.5 text-2xs shadow-soft sm:gap-x-2 sm:px-3 sm:py-2 sm:text-xs", replaying ? "hidden" : "flex")}>
        {(["topic", "knowledge", "tag", "question"] as const).map((k) => {
          const toggleable = k === "tag" || k === "question";
          const on = k === "tag" ? showTags : k === "question" ? showQuestions : true;
          const content = (
            <>
              <LegendMark kind={k} />
              {KIND_LABEL[k]}
              <span className="tabular text-ink-3">{counts[k]}</span>
            </>
          );
          return toggleable ? (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => (k === "tag" ? setShowTags((v) => !v) : setShowQuestions((v) => !v))}
              className={clsx("inline-flex h-7 items-center gap-1.5 rounded-lg px-1.5 transition-colors hover:bg-wash-2", on ? "text-ink" : "text-ink-3 line-through decoration-ink-3/60")}
              title={on ? `隐藏${KIND_LABEL[k]}` : `显示${KIND_LABEL[k]}`}
            >
              {content}
            </button>
          ) : (
            <span key={k} className="inline-flex h-7 items-center gap-1.5 px-1.5">
              {content}
            </span>
          );
        })}
        <span className="mx-1 hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
        <span className="inline-flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1 px-1.5 whitespace-nowrap text-ink-2" title="放大后题目是一株植物：熟悉是松树、模糊是新芽、不会和未学是种子；到期未复习的变成金褐色。知识点圆环表示其题目最近一次自评">
          {MASTERY_KEYS.map(([key, label]) => (
            <span key={key} className="inline-flex items-center gap-1">
              <PlantGlyph rating={key === "none" ? null : key} />
              {label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <PlantGlyph rating="good" due />
            到期
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block size-2.5 rounded-sm border-[1.5px] border-again" aria-hidden="true" />
            错题
          </span>
        </span>
      </div>

      {/* Bottom-right: camera controls */}
      <div data-map-ui className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-soft">
        <CtrlButton label="放大" icon={Plus} onClick={() => zoomBy(1.4)} />
        <CtrlButton label="缩小" icon={Minus} onClick={() => zoomBy(1 / 1.4)} />
        <CtrlButton label="适应画面" icon={Locate} onClick={() => fit(visibleIds)} />
        <CtrlButton label="全屏" icon={Expand} onClick={toggleFullscreen} />
        <CtrlButton label="列表视图" icon={List} onClick={() => setListView(true)} />
        {data.history.events.length > 0 && <CtrlButton label="回放这一年" icon={History} onClick={() => setReplaying(true)} />}
      </div>

      {replaying && (
        <ReplayBar
          start={data.history.start}
          days={data.history.days}
          onDay={showDay}
          onClose={() => {
            showDay(null);
            setReplaying(false);
          }}
        />
      )}

      {hover && !sel && (
        <div ref={tooltipRef} className="pointer-events-none absolute z-10 max-w-64 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-float" style={{ left: hover.x, top: hover.y }}>
          <div className="font-medium text-ink">{hover.node.label}</div>
          <div className="mt-0.5 text-ink-3">
            {KIND_LABEL[hover.node.kind]}
            {hover.node.kind === "question" && hover.node.type && ` · ${TYPE_LABEL[hover.node.type]}`}
            {hover.node.kind === "question" && ` · ${hover.node.rating ? RATING_LABEL[hover.node.rating] : "未练"}`}
            {hover.node.kind !== "question" && ` · ${neighbors(hover.node.id).size} 个关联`}
            {hover.node.kind !== "question" && " · 双击展开"}
          </div>
          {all.mastery.get(hover.node.id) && <MasteryBar m={all.mastery.get(hover.node.id)!} className="mt-2" />}
        </div>
      )}

      {sel && (
        <NodePanel
          node={sel}
          neighbors={selNeighbors}
          mastery={all.mastery.get(sel.id)}
          focused={focus === sel.id}
          onClose={() => setSelected(null)}
          onDrill={() => setPath((p) => (p.at(-1) === sel.id ? p : [...p, sel.id]))}
          onPick={(id) => {
            setSelected(id);
            if (visibleIds.has(id)) flyTo(id, Math.max(view.current.k, 1.4));
            else goTo(id);
          }}
        />
      )}
    </div>
  );
}


const MASTERY_KEYS = [
  ["good", "熟悉"],
  ["hard", "模糊"],
  ["again", "不会"],
  ["none", "未练"],
] as const;

/** The legend's mark for a kind, drawn as on the map. */
function LegendMark({ kind }: { kind: GraphNodeKind }) {
  if (kind === "topic") return <span className="inline-block size-2.5 rounded-full bg-[var(--graph-topic)] ring-2 ring-[var(--graph-topic)]/25 ring-offset-1 ring-offset-surface" aria-hidden="true" />;
  if (kind === "knowledge")
    return (
      <span className="relative inline-flex size-3 items-center justify-center rounded-full border-[2.5px] border-[var(--graph-knowledge)]/35" aria-hidden="true">
        <span className="absolute -inset-[2.5px] rounded-full border-[2.5px] border-transparent border-t-good border-r-good" />
        <span className="size-1 rounded-full bg-[var(--graph-knowledge)]" />
      </span>
    );
  if (kind === "tag") return <span className="inline-block size-2 rotate-45 rounded-[1px] border-[1.5px] border-[var(--graph-tag)] bg-surface" aria-hidden="true" />;
  return <span className="inline-block size-2 rounded-[2px] bg-good" aria-hidden="true" />;
}

/** How well a topic's or knowledge item's questions are known: one segmented bar with counts. */
function MasteryBar({ m, className, detailed = false }: { m: Mastery; className?: string; detailed?: boolean }) {
  const total = masteryTotal(m);
  if (!total) return null;
  return (
    <div className={className}>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-wash-2" role="img" aria-label={`熟悉 ${m.good}、模糊 ${m.hard}、不会 ${m.again}、未练 ${m.none}`}>
        {MASTERY_KEYS.map(([key]) =>
          m[key] ? <span key={key} style={{ width: `${(m[key] / total) * 100}%`, background: key === "none" ? "transparent" : `var(--${key})` }} /> : null,
        )}
      </div>
      {detailed && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-3">
          {MASTERY_KEYS.map(([key, label]) => (
            <span key={key} className="tabular">
              {label} {m[key]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** How long a whole year takes to replay. */
const REPLAY_MS = 12_000;

/**
 * 年度回放: plays the year back (twelve seconds, month by month with reduced motion) so the
 * map grows from bare ground into what it is today; the slider scrubs to any day.
 */
function ReplayBar({ start, days, onDay, onClose }: { start: string; days: number; onDay: (day: number) => { good: number; hard: number; again: number }; onClose: () => void }) {
  const [day, setDay] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [counts, setCounts] = useState({ good: 0, hard: 0, again: 0 });
  const at = useRef(0);
  const go = useCallback(
    (d: number) => {
      const clamped = Math.max(0, Math.min(days, Math.round(d)));
      at.current = clamped;
      setDay(clamped);
      setCounts(onDay(clamped));
    },
    [days, onDay],
  );
  useEffect(() => {
    if (!playing) return;
    if (at.current >= days) go(0);
    if (reducedMotion()) {
      const id = setInterval(() => {
        if (at.current >= days) return setPlaying(false);
        go(at.current + 30);
      }, 700);
      return () => clearInterval(id);
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = at.current + ((now - last) / REPLAY_MS) * days;
      last = now;
      if (Math.round(next) !== at.current) go(next);
      else at.current = next;
      if (next >= days) return setPlaying(false);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, days, go]);
  const date = new Date(Date.parse(`${start}T00:00:00Z`) + day * 86_400_000);
  return (
    <div data-map-ui className="absolute bottom-3 left-1/2 z-10 w-[min(32rem,calc(100%-6.5rem))] -translate-x-1/2 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-float backdrop-blur-md" role="group" aria-label="年度回放">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "暂停" : "播放"}
          className="zl-press flex size-9 shrink-0 items-center justify-center rounded-full bg-pine text-on-pine"
        >
          {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="tabular text-sm font-semibold">
              {date.getUTCFullYear()} 年 {date.getUTCMonth() + 1} 月 {date.getUTCDate()} 日
            </span>
            <span className="tabular truncate text-2xs text-ink-3" aria-live="off">
              熟悉 {counts.good} · 模糊 {counts.hard} · 不会 {counts.again}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={days}
            value={day}
            aria-label="回放到哪一天"
            onChange={(e) => {
              setPlaying(false);
              go(e.target.valueAsNumber);
            }}
            className="zl-range mt-1.5 h-2 w-full"
            style={{ ["--track" as string]: `linear-gradient(90deg, var(--jade) ${(day / days) * 100}%, var(--paper-2) ${(day / days) * 100}%)`, ["--thumb" as string]: "var(--pine)" } as React.CSSProperties}
          />
        </div>
        <button type="button" onClick={onClose} aria-label="结束回放，回到今天" className="zl-press flex size-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 hover:text-ink">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** The legend's plants, drawn like the map's: pine, sprout, seed; gold-brown when due. */
function PlantGlyph({ rating, due = false }: { rating: Rating | null; due?: boolean }) {
  const color = due ? "var(--sun)" : rating === "good" ? "var(--good)" : rating === "hard" ? "var(--hard)" : rating === "again" ? "var(--again)" : "var(--ink-3)";
  return (
    <svg viewBox="-6 -7 12 13" className="size-3 shrink-0" aria-hidden="true" style={{ color, opacity: rating ? 1 : 0.55 }}>
      {rating === "good" ? (
        <path d="M0-6.5 2.4-2.6h-1.2L3.4.7H1.9L4.5 4H.7v2h-1.4V4h-3.8l2.6-3.3h-1.5l2.2-3.3h-1.2z" fill="currentColor" />
      ) : rating === "hard" ? (
        <g fill="currentColor">
          <ellipse cx="-2.3" cy="-1.6" rx="2.6" ry="1.4" transform="rotate(-30 -2.3 -1.6)" />
          <ellipse cx="2.3" cy="-2.6" rx="2.6" ry="1.4" transform="rotate(30 2.3 -2.6)" />
          <rect x="-0.5" y="-1.8" width="1" height="7" />
        </g>
      ) : (
        <ellipse cx="0" cy="0.5" rx="2.8" ry="3.8" transform="rotate(25 0 0.5)" fill="currentColor" />
      )}
    </svg>
  );
}

function CtrlButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Plus; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="flex size-10 items-center justify-center text-ink-2 hover:bg-wash-2 hover:text-ink">
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

function NodePanel({
  node,
  neighbors,
  mastery,
  focused,
  onClose,
  onDrill,
  onPick,
}: {
  node: GraphNode;
  neighbors: GraphNode[];
  mastery?: Mastery;
  focused: boolean;
  onClose: () => void;
  onDrill: () => void;
  onPick: (id: string) => void;
}) {
  const id = rawId(node.id);
  const Icon = KIND_ICON[node.kind];
  const questions = neighbors.filter((n) => n.kind === "question").length;
  const knowledge = neighbors.filter((n) => n.kind === "knowledge").length;
  return (
    <aside
      data-map-ui
      key={node.id}
      className="absolute inset-x-3 bottom-3 z-20 flex max-h-[46%] animate-reveal flex-col overflow-hidden rounded-card border border-line bg-surface shadow-float sm:inset-x-auto sm:top-20 sm:right-16 sm:bottom-auto sm:max-h-[calc(100%-6rem)] sm:w-80"
      aria-label={`${KIND_LABEL[node.kind]}：${node.label}`}
    >
      <div className="flex items-start gap-3 border-b border-line p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `color-mix(in oklab, var(--graph-${node.kind}) 16%, transparent)`, color: `var(--graph-${node.kind})` }}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-ink-3">{KIND_LABEL[node.kind]}</div>
          <h2 className="mt-0.5 line-clamp-3 font-semibold leading-snug">{node.label}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="关闭" className="-mr-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 hover:text-ink">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className={clsx("space-y-3 p-4", scrollArea())}>
        {node.summary && <p className="text-sm leading-relaxed text-ink-2">{node.summary}</p>}
        {node.kind === "question" && (
          <p className="text-sm text-ink-2">
            {node.type && TYPE_LABEL[node.type]} · {node.rating ? `最近：${RATING_LABEL[node.rating]}` : "新题"}
            {node.wrong && <span className="ml-1 text-again">· 在错题本中</span>}
          </p>
        )}
        {node.kind !== "question" && (
          <p className="text-sm text-ink-3">
            {knowledge > 0 && `${knowledge} 个知识点 · `}
            {questions} 道关联题目 · {neighbors.length} 个关联节点
          </p>
        )}
        {mastery && <MasteryBar m={mastery} detailed />}
        <div className="grid grid-cols-2 gap-2">
          {node.kind !== "question" && !focused && (
            <button type="button" onClick={onDrill} className={buttonClass("primary", "sm", "col-span-2")}>
              <Network className="size-4" aria-hidden="true" />
              展开关联
            </button>
          )}
          {node.kind === "topic" && (
            <>
              <Link href={`/questions?topic=${id}`} className={buttonClass("secondary", "sm")}>
                题目
              </Link>
              <Link href={`/exams/new?topic=${id}`} className={buttonClass("secondary", "sm")}>
                专题考试
              </Link>
            </>
          )}
          {node.kind === "knowledge" && (
            <>
              <Link href={`/knowledge/${id}`} className={buttonClass("secondary", "sm")}>
                <ArrowUpRight className="size-4" aria-hidden="true" />
                打开
              </Link>
              <Link href={`/exams/new?knowledge=${id}`} className={buttonClass("secondary", "sm")}>
                知识点考试
              </Link>
              <Link href={`/questions?knowledge=${id}`} className={buttonClass("ghost", "sm", "col-span-2")}>
                查看全部关联题目
              </Link>
            </>
          )}
          {node.kind === "tag" && (
            <Link href={`/questions?tag=${id}`} className={buttonClass("secondary", "sm", "col-span-2")}>
              查看带此标签的题目
            </Link>
          )}
          {node.kind === "question" && (
            <Link href={`/questions/${id}`} className={buttonClass("primary", "sm", "col-span-2")}>
              <ArrowUpRight className="size-4" aria-hidden="true" />
              打开题目
            </Link>
          )}
        </div>
        {neighbors.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-ink-3">关联</h3>
            <ul className="-mx-1">
              {neighbors.slice(0, 40).map((n) => {
                const NIcon = KIND_ICON[n.kind];
                return (
                  <li key={n.id}>
                    <button type="button" onClick={() => onPick(n.id)} className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left text-sm hover:bg-wash-2">
                      <NIcon className="size-3.5 shrink-0" style={{ color: `var(--graph-${n.kind})` }} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{n.label}</span>
                      {n.kind === "question" && n.wrong && <span className="text-2xs text-again">错题</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {neighbors.length > 40 && <p className="mt-1 text-xs text-ink-3">还有 {neighbors.length - 40} 个…</p>}
          </div>
        )}
      </div>
    </aside>
  );
}

const LIST_QUESTIONS = 20;

/** Accessible alternative: the same hierarchy as nested lists (questions per knowledge item capped). */
function GraphList({ data, onBack }: { data: GraphData; onBack: () => void }) {
  // Children by parent, built once: scanning every link per node freezes the page on large graphs.
  const byParent = useMemo(() => {
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const m = new Map<string, GraphNode[]>();
    for (const l of data.links) {
      const t = byId.get(l.target);
      if (!t) continue;
      const list = m.get(l.source);
      if (list) list.push(t);
      else m.set(l.source, [t]);
    }
    return m;
  }, [data]);
  const children = (id: string, kind: GraphNodeKind) => (byParent.get(id) ?? []).filter((n) => n.kind === kind);
  const topics = data.nodes.filter((n) => n.kind === "topic");
  const orphanKnowledge = data.nodes.filter((n) => n.kind === "knowledge" && !n.topicId);
  return (
    <div className="rounded-card border border-line bg-surface p-5 shadow-soft">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">列表视图</h2>
        <button type="button" onClick={onBack} className={buttonClass("secondary", "sm")}>
          <Network className="size-4" aria-hidden="true" />
          返回图谱
        </button>
      </div>
      <ul className="space-y-4">
        {[...topics.map((t) => ({ t, ks: children(t.id, "knowledge"), qs: children(t.id, "question") })), { t: null, ks: orphanKnowledge, qs: [] as GraphNode[] }]
          .filter((g) => g.t || g.ks.length)
          .map(({ t, ks, qs }) => (
            <li key={t?.id ?? "none"}>
              <div className="flex items-center gap-2 font-medium">
                <FolderOpen className="size-4" style={{ color: "var(--graph-topic)" }} aria-hidden="true" />
                {t ? <Link href={`/questions?topic=${rawId(t.id)}`} className="hover:text-pine">{t.label}</Link> : "未分类知识点"}
              </div>
              <ul className="mt-1.5 ml-6 space-y-1.5 border-l border-line pl-4 text-sm">
                {t && children(t.id, "topic").length > 0 && (
                  <li className="text-ink-3">
                    子专题：
                    {children(t.id, "topic").map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && "、"}
                        <Link href={`/questions?topic=${rawId(c.id)}`} className="text-ink-2 hover:text-pine">
                          {c.label}
                        </Link>
                      </span>
                    ))}
                  </li>
                )}
                {ks.map((k) => {
                  const kq = children(k.id, "question");
                  return (
                    <li key={k.id}>
                      <Link href={`/knowledge/${rawId(k.id)}`} className="inline-flex items-center gap-1.5 hover:text-pine">
                        <BookOpen className="size-3.5" style={{ color: "var(--graph-knowledge)" }} aria-hidden="true" />
                        {k.label}
                      </Link>
                      {kq.length > 0 && (
                        <ul className="mt-1 ml-5 space-y-0.5 text-ink-2">
                          {kq.slice(0, LIST_QUESTIONS).map((q) => (
                            <li key={q.id}>
                              <Link href={`/questions/${rawId(q.id)}`} className="line-clamp-1 hover:text-pine">
                                {q.label}
                                {q.wrong && <span className="ml-1 text-xs text-again">（错题）</span>}
                              </Link>
                            </li>
                          ))}
                          {kq.length > LIST_QUESTIONS && (
                            <li>
                              <Link href={`/questions?knowledge=${rawId(k.id)}`} className="text-ink-3 hover:text-pine">
                                还有 {kq.length - LIST_QUESTIONS} 道…
                              </Link>
                            </li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
                {qs.length > 0 && <li className="text-ink-3">另有 {qs.length} 道未关联知识点的题目</li>}
              </ul>
            </li>
          ))}
      </ul>
    </div>
  );
}
