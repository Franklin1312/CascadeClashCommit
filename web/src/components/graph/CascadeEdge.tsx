"use client";

import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";

export type CascadeEdgeData = { kind: "dep" | "watch"; active?: boolean; label?: string };
export type CascadeEdgeType = Edge<CascadeEdgeData, "cascade">;

/** Dependencies in grey (amber while a trigger crosses); "reacts to" links in the escrow teal. */
export const EDGE_COLORS = {
  dep: { base: "#b9c0c3", hot: "#a86f0c" },
  watch: { base: "#8dbcc7", hot: "#1b6c80" },
};

/** Dependency edge (solid) or "reacts to" edge (dashed). Small dots travel along it while a cascade step crosses. */
export function CascadeEdge(props: EdgeProps<CascadeEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd } = props;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const watch = data?.kind === "watch";
  const active = !!data?.active;
  const { base, hot } = EDGE_COLORS[watch ? "watch" : "dep"];

  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: active ? hot : base,
          strokeWidth: active ? 2.5 : 1.75,
          strokeDasharray: watch ? "6 5" : undefined,
          transition: "stroke 300ms, stroke-width 300ms",
        }}
      />
      {active &&
        [0, 1, 2].map((i) => (
          <circle key={i} r={3.5} fill={hot}>
            <animateMotion dur="1.2s" repeatCount="indefinite" begin={`${i * 0.4}s`} path={path} />
          </circle>
        ))}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className="nodrag nopan pointer-events-none absolute rounded bg-accent-pale px-1.5 py-0.5 font-mono text-xs font-medium text-accent-ink"
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
