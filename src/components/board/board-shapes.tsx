import { clsx } from "clsx";
import { Boxes, Database, Folder, Globe, type LucideIcon, ListOrdered, MonitorSmartphone, SquareDashed, StickyNote, Waypoints, Zap } from "lucide-react";
import { BOARD_LIMITS, boardText, bounds, canLink, edgeLine, edgePath, KIND_LABEL, nameOf, noteLines, rectOf, textWidth, wrapText, type Board, type BoardEdge, type BoardNode, type NodeKind } from "@/lib/design-board";

export const KIND_ICON: Record<NodeKind, LucideIcon> = {
  client: MonitorSmartphone,
  gateway: Waypoints,
  service: Boxes,
  cache: Zap,
  database: Database,
  queue: ListOrdered,
  storage: Folder,
  external: Globe,
  note: StickyNote,
  group: SquareDashed,
};

/** The tint of a kind; the icon and the name say what it is, never the colour alone. */
export const KIND_COLOR: Record<NodeKind, string> = {
  client: "var(--sky)",
  gateway: "var(--sun)",
  service: "var(--jade)",
  cache: "var(--dawn)",
  database: "var(--pine)",
  queue: "var(--rose)",
  storage: "var(--clay)",
  external: "var(--ink-3)",
  note: "var(--sun)",
  group: "var(--line-strong)",
};

/** A component, note or group. `ring`: selected, or where a connection would end. */
export function NodeShape({ node, ring }: { node: BoardNode; ring?: boolean }) {
  const r = rectOf(node);
  const color = KIND_COLOR[node.kind];
  const outline = ring && <rect x={r.x - 4} y={r.y - 4} width={r.w + 8} height={r.h + 8} rx={node.kind === "note" ? 10 : 18} className="fill-none stroke-pine" strokeWidth={2} />;
  if (node.kind === "group") {
    return (
      <>
        <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={16} fill="color-mix(in oklab, var(--jade) 7%, transparent)" className="stroke-field-line" strokeWidth={1.25} strokeDasharray="6 5" />
        <text x={r.x + 14} y={r.y + 22} fontSize={12.5} fontWeight={600} className="fill-ink-2">
          {wrapText(nameOf(node), (r.w - 28) / 12.5, 1)[0]}
        </text>
        {outline}
      </>
    );
  }
  if (node.kind === "note") {
    return (
      <>
        <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={6} className="fill-sun-soft" stroke={`color-mix(in oklab, ${color} 55%, transparent)`} />
        <text fontSize={13} className="fill-ink">
          {noteLines(node).map((line, i) => (
            <tspan key={i} x={r.x + 12} y={r.y + 23 + i * 18}>
              {line}
            </tspan>
          ))}
        </text>
        {outline}
      </>
    );
  }
  const Icon = KIND_ICON[node.kind];
  const lines = wrapText(nameOf(node), (r.w - 58) / 13, 2);
  return (
    <>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={14} className="fill-surface" stroke={`color-mix(in oklab, ${color} 60%, var(--field-line))`} strokeWidth={1.25} />
      <rect x={r.x + 10} y={r.y + r.h / 2 - 15} width={30} height={30} rx={9} fill={`color-mix(in oklab, ${color} 24%, var(--surface))`} />
      <Icon x={r.x + 17} y={r.y + r.h / 2 - 8} width={16} height={16} className="text-ink-2" aria-hidden="true" />
      <text fontSize={13} fontWeight={500} className="fill-ink">
        {lines.map((line, i) => (
          <tspan key={i} x={r.x + 49} y={r.y + r.h / 2 + 4.5 + (i - (lines.length - 1) / 2) * 17}>
            {line}
          </tspan>
        ))}
      </text>
      {outline}
    </>
  );
}

export function EdgeShape({ board, edge, selected }: { board: Board; edge: BoardEdge; selected?: boolean }) {
  const line = edgeLine(board, edge);
  if (!line) return null;
  const { from, to, middle } = line;
  const last = line.bend ?? from;
  const a = Math.atan2(to.y - last.y, to.x - last.x);
  const back = (angle: number) => `${to.x - 10 * Math.cos(a + angle)},${to.y - 10 * Math.sin(a + angle)}`;
  const label = wrapText(edge.label.trim(), BOARD_LIMITS.label, 1)[0];
  const w = textWidth(label) * 12 + 12;
  // Beside a line that runs across, so the arrow stays visible between components close together.
  const y = !line.bend && Math.abs(to.y - from.y) < Math.abs(to.x - from.x) * 0.35 ? middle.y - 14 : middle.y;
  return (
    <>
      <path d={edgePath(line, 7)} fill="none" className={selected ? "stroke-pine" : "stroke-ink-3"} strokeWidth={selected ? 2.5 : 1.5} strokeDasharray={edge.async ? "6 5" : undefined} />
      <polygon points={`${to.x},${to.y} ${back(0.45)} ${back(-0.45)}`} className={selected ? "fill-pine" : "fill-ink-3"} />
      {label && (
        <>
          <rect x={middle.x - w / 2} y={y - 10} width={w} height={20} rx={7} className={clsx("fill-surface", selected ? "stroke-pine" : "stroke-line")} />
          <text x={middle.x} y={y + 4} fontSize={12} textAnchor="middle" className={selected ? "fill-pine" : "fill-ink-2"}>
            {label}
          </text>
        </>
      )}
    </>
  );
}

export const boardSummary = (b: Board) => `${b.nodes.filter((n) => canLink(n.kind)).length} 个组件，${b.edges.length} 条连线`;
export const nodeName = (n: BoardNode) => (n.label.trim() ? `${KIND_LABEL[n.kind]} ${n.label.trim()}` : KIND_LABEL[n.kind]);

/** The whole board as a still picture, scaled down to fit (never up). Screen readers get it as text. */
export function BoardPicture({ board, className }: { board: Board; className?: string }) {
  const box = bounds(board);
  return (
    <>
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} width={box.w} height={box.h} className={clsx("mx-auto block h-auto max-w-full", className)} role="img" aria-label={`架构图：${boardSummary(board)}`}>
        {board.nodes.filter((n) => n.kind === "group").map((n) => <NodeShape key={n.id} node={n} />)}
        {board.edges.map((e) => <EdgeShape key={e.id} board={board} edge={e} />)}
        {board.nodes.filter((n) => n.kind !== "group").map((n) => <NodeShape key={n.id} node={n} />)}
      </svg>
      <p className="sr-only whitespace-pre-line">{boardText(board)}</p>
    </>
  );
}
