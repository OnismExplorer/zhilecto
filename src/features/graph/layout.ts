import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import type { GraphLink, GraphNodeKind } from "./service";

/**
 * Force layout of the knowledge graph, independent of the page: it runs in a Web Worker
 * (layout.worker.ts) so thousands of nodes never block scrolling, typing or the camera, and on
 * the main thread in small time slices where workers are unavailable.
 */
export type LayoutNode = { kind: GraphNodeKind; r: number; x: number; y: number; fx?: number | null; fy?: number | null };
export type LayoutLink = { s: number; t: number; kind: GraphLink["kind"] };
export type LayoutInit = { gen: number; nodes: LayoutNode[]; links: LayoutLink[]; anchor: number | null; alpha: number; reduced: boolean };

export type LayoutCommand =
  | ({ type: "init" } & LayoutInit)
  | { type: "pin"; gen: number; index: number; x: number; y: number }
  | { type: "release"; gen: number; index: number; keep: boolean }
  | { type: "stop" };
/** Positions as [x0, y0, x1, y1, …] in node order; `done` once the layout has settled. */
export type LayoutUpdate = { gen: number; positions: Float32Array; done: boolean };

type Node = LayoutNode & SimulationNodeDatum;
type Link = SimulationLinkDatum<Node> & { kind: GraphLink["kind"] };

/** Above this many nodes the layout trades a little smoothness for speed. */
export const LARGE_GRAPH = 1500;

export function createLayout(post: (u: LayoutUpdate) => void, sliceMs = 12) {
  let sim: Simulation<Node, Link> | null = null;
  let nodes: Node[] = [];
  let gen = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const emit = (done: boolean) => {
    const positions = new Float32Array(nodes.length * 2);
    nodes.forEach((n, i) => {
      positions[i * 2] = n.x!;
      positions[i * 2 + 1] = n.y!;
    });
    post({ gen, positions, done });
  };

  // Ticks for up to `sliceMs`, reports positions, then yields (so messages and input get through).
  const loop = () => {
    timer = null;
    if (!sim) return;
    const start = performance.now();
    do sim.tick();
    while (performance.now() - start < sliceMs && sim.alpha() >= sim.alphaMin());
    const done = sim.alpha() < sim.alphaMin();
    emit(done);
    if (!done) timer = setTimeout(loop, 0);
  };
  const wake = () => {
    if (!timer) timer = setTimeout(loop, 0);
  };

  return {
    run(cmd: LayoutCommand) {
      if (cmd.type === "stop") {
        if (timer) clearTimeout(timer);
        timer = null;
        sim = null;
        return;
      }
      if (cmd.type === "init") {
        gen = cmd.gen;
        nodes = cmd.nodes.map((n) => ({ ...n }));
        const links: Link[] = cmd.links.map((l) => ({ source: nodes[l.s], target: nodes[l.t], kind: l.kind }));
        const large = nodes.length > LARGE_GRAPH;
        const anchor = cmd.anchor !== null ? nodes[cmd.anchor] : null;
        if (anchor) [anchor.fx, anchor.fy] = [anchor.x, anchor.y];
        sim = forceSimulation<Node, Link>(nodes)
          .stop()
          .force(
            "link",
            forceLink<Node, Link>(links)
              .distance((l) => (l.kind === "tests" ? 34 : l.kind === "contains" ? 64 : l.kind === "mentions" ? 80 : 70))
              .strength((l) => (l.kind === "tagged" ? 0.3 : l.kind === "mentions" ? 0.35 : 0.7)),
          )
          .force("charge", forceManyBody<Node>().strength((n) => (n.kind === "topic" ? -260 : n.kind === "knowledge" ? -90 : n.kind === "tag" ? -50 : -22)).distanceMax(large ? 360 : 520).theta(large ? 1.2 : 0.9))
          .force("collide", forceCollide<Node>((n) => n.r + 3).iterations(1))
          .force("x", forceX<Node>(anchor?.x ?? 0).strength(0.035))
          .force("y", forceY<Node>(anchor?.y ?? 0).strength(0.035))
          .alpha(cmd.alpha)
          // Large graphs settle faster (fewer, cheaper rounds); small ones get the full, smooth animation.
          .alphaDecay(cmd.reduced ? 0.08 : large ? 0.05 : 0.025)
          .alphaMin(0.005)
          .velocityDecay(large ? 0.55 : 0.4);
        wake();
        return;
      }
      if (!sim || cmd.gen !== gen || !nodes[cmd.index]) return;
      const n = nodes[cmd.index];
      if (cmd.type === "pin") {
        [n.fx, n.fy] = [cmd.x, cmd.y];
        sim.alphaTarget(0.25);
        if (sim.alpha() < 0.25) sim.alpha(0.25);
      } else {
        sim.alphaTarget(0);
        if (!cmd.keep) [n.fx, n.fy] = [null, null];
      }
      wake();
    },
  };
}
