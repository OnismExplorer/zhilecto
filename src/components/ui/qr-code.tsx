"use client";

import { useMemo } from "react";
import { qrSvg } from "@/lib/qr";

/**
 * A QR code for a link, as SVG (sharp at any size; dark ink on white whatever the theme, which is
 * what scanners expect). With `logo` the brand mark sits in the middle.
 */
export function QrCode({ value, logo = true, label, className }: { value: string; logo?: boolean; label: string; className?: string }) {
  const q = useMemo(() => qrSvg(value, logo), [value, logo]);
  return (
    <svg viewBox={`0 0 ${q.cells} ${q.cells}`} role="img" aria-label={label} className={className ?? "size-40"} shapeRendering="crispEdges">
      <rect width={q.cells} height={q.cells} rx={1.5} fill="#ffffff" />
      <path d={q.modules} fill="#15201b" />
      {q.eyes.map(({ x, y }) => (
        <g key={`${x}-${y}`} fill="#15201b" shapeRendering="geometricPrecision">
          <path fillRule="evenodd" d={roundedSquare(x, y, 7, 2) + roundedSquare(x + 1, y + 1, 5, 1.3)} />
          <path d={roundedSquare(x + 2, y + 2, 3, 0.9)} />
        </g>
      ))}
      {q.logo && (
        <g shapeRendering="geometricPrecision">
          <rect x={q.logo.at} y={q.logo.at} width={q.logo.span} height={q.logo.span} rx={q.logo.span * 0.22} fill="#ffffff" />
          <image
            href="/brand/zhilecto-mark.png"
            x={q.logo.at + q.logo.span * 0.16}
            y={q.logo.at + q.logo.span * 0.16}
            width={q.logo.span * 0.68}
            height={q.logo.span * 0.68}
            preserveAspectRatio="xMidYMid meet"
          />
        </g>
      )}
    </svg>
  );
}

function roundedSquare(x: number, y: number, s: number, r: number) {
  return `M${x + r} ${y}h${s - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${s - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${s - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${s - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}z`;
}
