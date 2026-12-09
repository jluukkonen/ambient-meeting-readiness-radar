import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronUp,
  ExternalLink,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  GraphNeighborhood,
  GraphNode,
  GraphRelationship,
  NodeLabel,
  ProactiveNudge,
} from '../data/mockGraphService';

const NODE_HALF_W = 76;
const NODE_HALF_H = 27;
const MIN_CLEARANCE_X = NODE_HALF_W * 2 + 28; // 180px
const MIN_CLEARANCE_Y = NODE_HALF_H * 2 + 26; // 80px
const BASE_VIEW_W = 820;
const BASE_VIEW_H = 520;

function computeAutoLayout(
  nodes: GraphNode[],
  relationships: GraphRelationship[]
): Record<string, { x: number; y: number }> {
  const result: Record<string, { x: number; y: number }> = {};
  if (nodes.length === 0) return result;

  // Check if incoming coordinates already have zero collisions
  let hasCollision = false;
  for (let i = 0; i < nodes.length && !hasCollision; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (
        Math.abs(nodes[i].x - nodes[j].x) < MIN_CLEARANCE_X - 4 &&
        Math.abs(nodes[i].y - nodes[j].y) < MIN_CLEARANCE_Y - 4
      ) {
        hasCollision = true;
        break;
      }
    }
  }

  if (nodes.length <= 10 && !hasCollision) {
    for (const node of nodes) {
      result[node.id] = { x: node.x, y: node.y };
    }
    return result;
  }

  // Deterministic spread preserving clusters
  const meanX = nodes.reduce((sum, n) => sum + n.x, 0) / nodes.length;
  const meanY = nodes.reduce((sum, n) => sum + n.y, 0) / nodes.length;
  const spreadScale = nodes.length > 12 ? 1.55 : nodes.length > 10 ? 1.42 : 1.16;

  const pts = nodes.map((node, index) => ({
    id: node.id,
    x: meanX + (node.x - meanX) * spreadScale + ((index % 3) - 1) * 3,
    y:
      meanY +
      (node.y - meanY) * spreadScale +
      (Math.floor(index / 3) % 2 ? 2 : -2),
    anchorX: meanX + (node.x - meanX) * spreadScale,
    anchorY: meanY + (node.y - meanY) * spreadScale,
  }));

  const indexById = new Map<string, number>();
  pts.forEach((p, idx) => indexById.set(p.id, idx));

  const edges: Array<[number, number]> = [];
  for (const rel of relationships) {
    const a = indexById.get(rel.source);
    const b = indexById.get(rel.target);
    if (a !== undefined && b !== undefined && a !== b) {
      edges.push([a, b]);
    }
  }

  // Phase 1: AABB separation + gentle edge spring cohesion
  for (let iter = 0; iter < 130; iter++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[i].x;
        const dy = pts[j].y - pts[i].y;
        const overlapX = MIN_CLEARANCE_X - Math.abs(dx);
        const overlapY = MIN_CLEARANCE_Y - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          if (overlapX * 0.65 < overlapY) {
            const dir = dx === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dx);
            const shift = overlapX / 2 + 1;
            pts[i].x -= dir * shift;
            pts[j].x += dir * shift;
          } else {
            const dir = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
            const shift = overlapY / 2 + 1;
            pts[i].y -= dir * shift;
            pts[j].y += dir * shift;
          }
        }
      }
    }

    if (iter < 75) {
      for (const [a, b] of edges) {
        const dx = pts[b].x - pts[a].x;
        const dy = pts[b].y - pts[a].y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist > 250) {
          const pull = (dist - 250) * 0.011;
          const px = (dx / dist) * pull;
          const py = (dy / dist) * pull;
          pts[a].x += px;
          pts[a].y += py;
          pts[b].x -= px;
          pts[b].y -= py;
        }
      }
      for (const p of pts) {
        p.x += (p.anchorX - p.x) * 0.005;
        p.y += (p.anchorY - p.y) * 0.005;
      }
    }
  }

  // Phase 2: Strict AABB collision guarantee (zero overlaps)
  for (let iter = 0; iter < 120; iter++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[i].x;
        const dy = pts[j].y - pts[i].y;
        const overlapX = MIN_CLEARANCE_X - Math.abs(dx);
        const overlapY = MIN_CLEARANCE_Y - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapX * 0.65 < overlapY) {
            const dir = dx === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dx);
            const shift = overlapX / 2 + 0.75;
            pts[i].x -= dir * shift;
            pts[j].x += dir * shift;
          } else {
            const dir = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
            const shift = overlapY / 2 + 0.75;
            pts[i].y -= dir * shift;
            pts[j].y += dir * shift;
          }
        }
      }
    }
    if (!moved) break;
  }

  for (const p of pts) {
    result[p.id] = { x: Math.round(p.x), y: Math.round(p.y) };
  }
  return result;
}

function clipToNodeBorder(
  from: { x: number; y: number },
  to: { x: number; y: number },
  padX: number,
  padY: number
): { x: number; y: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return from;
  const scaleX = dx !== 0 ? padX / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const scaleY = dy !== 0 ? padY / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const t = Math.min(scaleX, scaleY, 0.48);
  return {
    x: from.x + dx * t,
    y: from.y + dy * t,
  };
}

interface ContextGraphPanelProps {
  nodes: GraphNode[];
  relationships: GraphRelationship[];
  selectedNodeId: string;
  activeNudge: ProactiveNudge | null;
  neighborhood: GraphNeighborhood | null;
  inspectorOpen: boolean;
  onInspectorOpenChange: (open: boolean) => void;
  onSelectNode: (nodeId: string, openInspector?: boolean) => void;
  onClearNudgeFocus: () => void;
  pathBadgeLabel?: string;
  surface?: 'paper' | 'pond';
  onCanvasRipple?: (nx: number, ny: number) => void;
}

const NODE_STYLE: Record<
  NodeLabel,
  { fill: string; stroke: string; text: string; shortCode: string }
> = {
  Event: {
    fill: '#FEF3C7',
    stroke: '#D97706',
    text: '#92400E',
    shortCode: 'EVT',
  },
  Document: {
    fill: '#DBEAFE',
    stroke: '#2563EB',
    text: '#1E40AF',
    shortCode: 'DOC',
  },
  Person: {
    fill: '#EDE9FE',
    stroke: '#7C3AED',
    text: '#5B21B6',
    shortCode: 'PER',
  },
  Task: {
    fill: '#FEE2E2',
    stroke: '#DC2626',
    text: '#991B1B',
    shortCode: 'TSK',
  },
  Project: {
    fill: '#D1FAE5',
    stroke: '#059669',
    text: '#065F46',
    shortCode: 'PRJ',
  },
};

const ALL_LABELS: NodeLabel[] = ['Event', 'Document', 'Person', 'Task', 'Project'];

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export const ContextGraphPanel: React.FC<ContextGraphPanelProps> = ({
  nodes,
  relationships,
  selectedNodeId,
  activeNudge,
  neighborhood,
  inspectorOpen,
  onInspectorOpenChange,
  onSelectNode,
  onClearNudgeFocus,
  pathBadgeLabel = 'Risk path active',
  surface = 'paper',
  onCanvasRipple,
}) => {
  const isPond = surface === 'pond';
  const [zoom, setZoom] = useState<number>(1);
  const [filterLabel, setFilterLabel] = useState<NodeLabel | 'ALL'>('ALL');
  const [nodePositions, setNodePositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean }>({
    x: 0,
    y: 0,
    moved: false,
  });

  const layoutSignature = useMemo(
    () => nodes.map((n) => `${n.id}:${n.x},${n.y}`).join('|'),
    [nodes]
  );

  useEffect(() => {
    setNodePositions({});
  }, [layoutSignature]);

  const autoLayout = useMemo(
    () => computeAutoLayout(nodes, relationships),
    [nodes, relationships]
  );

  const baseBounds = useMemo(() => {
    if (nodes.length === 0) {
      return { x: 0, y: 0, width: BASE_VIEW_W, height: BASE_VIEW_H };
    }
    const padX = NODE_HALF_W + 40;
    const padY = NODE_HALF_H + 46;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const node of nodes) {
      const pos = autoLayout[node.id] ?? { x: node.x, y: node.y };
      minX = Math.min(minX, pos.x - padX);
      maxX = Math.max(maxX, pos.x + padX);
      minY = Math.min(minY, pos.y - padY);
      maxY = Math.max(maxY, pos.y + padY);
    }

    const rawW = Math.max(BASE_VIEW_W, maxX - minX);
    const rawH = Math.max(BASE_VIEW_H, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    return {
      x: cx - rawW / 2,
      y: cy - rawH / 2,
      width: rawW,
      height: rawH,
    };
  }, [nodes, autoLayout]);

  const getCoords = (node: GraphNode) => {
    return (
      nodePositions[node.id] ?? autoLayout[node.id] ?? { x: node.x, y: node.y }
    );
  };

  // Highlighted subgraph
  const highlightedNodeIds = new Set<string>();
  const highlightedEdgeIds = new Set<string>();

  if (activeNudge) {
    activeNudge.relatedNodeIds.forEach((id) => highlightedNodeIds.add(id));
    activeNudge.relatedEdgeIds.forEach((id) => highlightedEdgeIds.add(id));
  } else if (neighborhood) {
    highlightedNodeIds.add(neighborhood.centerNode.id);
    neighborhood.connectedNodes.forEach((n) => highlightedNodeIds.add(n.id));
    neighborhood.relationships.forEach((r) => highlightedEdgeIds.add(r.id));
  }

  const viewBoxWidth = baseBounds.width / zoom;
  const viewBoxHeight = baseBounds.height / zoom;
  const viewBoxX = baseBounds.x + (baseBounds.width - viewBoxWidth) / 2;
  const viewBoxY = baseBounds.y + (baseBounds.height - viewBoxHeight) / 2;

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingNodeId) return;
    if (
      Math.hypot(
        e.clientX - dragStartRef.current.x,
        e.clientY - dragStartRef.current.y
      ) > 4
    ) {
      dragStartRef.current.moved = true;
    }

    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();

    const rawX =
      viewBoxX + ((e.clientX - rect.left) / rect.width) * viewBoxWidth;
    const rawY =
      viewBoxY + ((e.clientY - rect.top) / rect.height) * viewBoxHeight;

    const minDragX = baseBounds.x + NODE_HALF_W + 14;
    const maxDragX = baseBounds.x + baseBounds.width - NODE_HALF_W - 14;
    const minDragY = baseBounds.y + NODE_HALF_H + 14;
    const maxDragY = baseBounds.y + baseBounds.height - NODE_HALF_H - 14;

    const clampedX = Math.max(minDragX, Math.min(maxDragX, Math.round(rawX)));
    const clampedY = Math.max(minDragY, Math.min(maxDragY, Math.round(rawY)));

    setNodePositions((prev) => ({
      ...prev,
      [draggingNodeId]: { x: clampedX, y: clampedY },
    }));
  };

  const handleResetView = () => {
    setZoom(1);
    setFilterLabel('ALL');
    setNodePositions({});
    onClearNudgeFocus();
  };

  const inspectorNode =
    neighborhood?.centerNode ??
    nodes.find((n) => n.id === selectedNodeId) ??
    nodes[0];

  const inspectorEntries = useMemo(() => {
    if (!inspectorNode) return { meta: [] as Array<[string, string]>, excerpt: null as string | null };
    const meta: Array<[string, string]> = [];
    let excerpt: string | null = null;
    for (const [key, value] of Object.entries(inspectorNode.properties)) {
      if (key === 'content' && typeof value === 'string' && value.trim()) {
        excerpt = value.trim();
        continue;
      }
      meta.push([key, String(value)]);
    }
    return { meta, excerpt };
  }, [inspectorNode]);

  return (
    <section
      aria-labelledby="context-graph-heading"
      data-no-ripple={isPond || undefined}
      className={
        isPond
          ? 'relative flex h-full flex-col overflow-hidden rounded-[22px]'
          : 'relative flex h-full flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white ambient-card-shadow'
      }
    >
      {/* Slim Architectural Toolbar */}
      <div
        className={
          isPond
            ? 'apple-glass-bar mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 shrink-0'
            : 'flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] bg-white px-4 py-2.5 shrink-0'
        }
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2
              id="context-graph-heading"
              className={
                isPond
                  ? 'font-editorial text-[20px] leading-none text-[#15201D] whitespace-nowrap'
                  : 'font-display text-sm font-bold tracking-[-0.015em] text-[#141518] whitespace-nowrap'
              }
            >
              {isPond ? 'Beneath the Surface' : 'Connected Context Graph'}
            </h2>
            <span className="font-mono text-[11px] text-[#5B6D67] tabular-nums whitespace-nowrap">
              {nodes.length} nodes · {relationships.length} edges
            </span>
          </div>

          {activeNudge && (
            <button
              type="button"
              onClick={onClearNudgeFocus}
              title="Clear highlighted risk path"
              className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50/85 px-2.5 py-0.5 text-[11px] font-medium text-[#C2410C] hover:bg-orange-100/80 transition-colors cursor-pointer max-w-[230px]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C2410C]" aria-hidden="true" />
              <span className="truncate">{pathBadgeLabel}</span>
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Filter Pills + Zoom Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter graph by entity label"
            className="inline-flex items-center gap-0.5 rounded-full border border-black/[0.06] bg-[#F5F4F0] p-0.5"
          >
            <button
              type="button"
              onClick={() => setFilterLabel('ALL')}
              className={`relative rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filterLabel === 'ALL'
                  ? 'text-[#141518]'
                  : 'text-[#6F727A] hover:text-[#141518]'
              }`}
            >
              {filterLabel === 'ALL' && (
                <motion.span
                  layoutId="graph-label-pill"
                  transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                  className="absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,26,0.08)]"
                />
              )}
              <span className="relative z-10">All</span>
            </button>

            {ALL_LABELS.map((label) => {
              const style = NODE_STYLE[label];
              const isActive = filterLabel === label;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    setFilterLabel((curr) => (curr === label ? 'ALL' : label))
                  }
                  className={`relative inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'text-[#141518]'
                      : 'text-[#6F727A] hover:text-[#141518]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="graph-label-pill"
                      transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                      className="absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,26,0.08)]"
                    />
                  )}
                  <span
                    className="relative z-10 h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: style.stroke }}
                    aria-hidden="true"
                  />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-full border border-black/[0.07] bg-[#FAF9F6] p-0.5">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(1.45, Number((z + 0.15).toFixed(2))))
              }
              aria-label="Zoom in graph"
              className="rounded-full p-1.5 text-[#555861] hover:bg-white hover:text-[#141518] transition-colors cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))
              }
              aria-label="Zoom out graph"
              className="rounded-full p-1.5 text-[#555861] hover:bg-white hover:text-[#141518] transition-colors cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              title="Reset view and layout"
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[#555861] hover:bg-white hover:text-[#141518] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>Fit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Breathing Interactive SVG Graph Canvas */}
      <div
        className={`relative flex-1 min-h-[420px] select-none overflow-hidden ${
          isPond ? 'bg-transparent' : 'bg-[#FAF9F6]'
        }`}
      >
        <svg
          data-testid="context-graph-svg"
          viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
          className="h-full w-full"
          onPointerMove={handleSvgPointerMove}
          onPointerUp={() => setDraggingNodeId(null)}
          onPointerLeave={() => {
            setDraggingNodeId(null);
            setHoveredEdgeId(null);
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              if (inspectorOpen) onInspectorOpenChange(false);
              if (isPond && onCanvasRipple) {
                onCanvasRipple(
                  event.clientX / (window.innerWidth || 1),
                  event.clientY / (window.innerHeight || 1)
                );
              }
            }
          }}
        >
          <defs>
            <pattern
              id="ambient-paper-dots"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1" fill="#D5D2C8" opacity="0.7" />
            </pattern>
            <filter
              id="ambient-node-shadow"
              x="-12%"
              y="-18%"
              width="124%"
              height="148%"
            >
              <feDropShadow
                dx="0"
                dy="2"
                stdDeviation="3"
                floodColor="#141518"
                floodOpacity="0.06"
              />
            </filter>
            <filter
              id="ambient-node-shadow-active"
              x="-15%"
              y="-22%"
              width="130%"
              height="156%"
            >
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="5"
                floodColor="#141518"
                floodOpacity="0.12"
              />
            </filter>
            {isPond && (
              <>
                <linearGradient id="ambient-pond-node" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#FCFFFE" />
                  <stop offset="0.55" stopColor="#EEF8F3" />
                  <stop offset="1" stopColor="#DCEEE7" />
                </linearGradient>
                <filter
                  id="ambient-pond-node-shadow"
                  x="-30%"
                  y="-40%"
                  width="160%"
                  height="200%"
                >
                  <feDropShadow
                    dx="0"
                    dy="8"
                    stdDeviation="8"
                    floodColor="#04201B"
                    floodOpacity="0.3"
                  />
                </filter>
                <filter
                  id="ambient-pond-node-shadow-active"
                  x="-40%"
                  y="-60%"
                  width="180%"
                  height="240%"
                >
                  <feDropShadow
                    dx="0"
                    dy="2"
                    stdDeviation="3"
                    floodColor="#D6FFF0"
                    floodOpacity="0.55"
                  />
                  <feDropShadow
                    dx="0"
                    dy="12"
                    stdDeviation="12"
                    floodColor="#04201B"
                    floodOpacity="0.42"
                  />
                </filter>
              </>
            )}
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={isPond ? '#FFFFFF' : '#141518'} />
            </marker>
            <marker
              id="arrow-risk"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={isPond ? '#FB923C' : '#C2410C'} />
            </marker>
            <marker
              id="arrow-muted"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path
                d="M 0 1 L 10 5 L 0 9 z"
                fill={isPond ? 'rgba(240, 252, 246, 0.72)' : '#A8A49B'}
              />
            </marker>
          </defs>

          {!isPond && (
            <rect
              x={viewBoxX}
              y={viewBoxY}
              width={viewBoxWidth}
              height={viewBoxHeight}
              fill="url(#ambient-paper-dots)"
              onClick={() => {
                if (inspectorOpen) onInspectorOpenChange(false);
              }}
            />
          )}

          {/* Relationships / Patch-Cable Edges */}
          {(() => {
            const pairGroups = new Map<string, GraphRelationship[]>();
            for (const rel of relationships) {
              const pairKey =
                rel.source < rel.target
                  ? `${rel.source}::${rel.target}`
                  : `${rel.target}::${rel.source}`;
              const list = pairGroups.get(pairKey) ?? [];
              list.push(rel);
              pairGroups.set(pairKey, list);
            }

            const renderedEdges = relationships
              .map((rel) => {
                const sourceNode = nodes.find((n) => n.id === rel.source);
                const targetNode = nodes.find((n) => n.id === rel.target);
                if (!sourceNode || !targetNode) return null;

                const s = getCoords(sourceNode);
                const t = getCoords(targetNode);
                const startPt = clipToNodeBorder(
                  s,
                  t,
                  NODE_HALF_W + 4,
                  NODE_HALF_H + 4
                );
                const endPt = clipToNodeBorder(
                  t,
                  s,
                  NODE_HALF_W + 7,
                  NODE_HALF_H + 7
                );

                const dx = endPt.x - startPt.x;
                const dy = endPt.y - startPt.y;
                const dist = Math.hypot(dx, dy) || 1;
                const nx = -dy / dist;
                const ny = dx / dist;

                const pairKey =
                  rel.source < rel.target
                    ? `${rel.source}::${rel.target}`
                    : `${rel.target}::${rel.source}`;
                const siblings = pairGroups.get(pairKey) ?? [rel];
                const siblingIdx = siblings.findIndex((item) => item.id === rel.id);
                const curveOffset =
                  siblings.length > 1
                    ? (siblingIdx - (siblings.length - 1) / 2) * 38
                    : 0;

                const cx = (startPt.x + endPt.x) / 2 + nx * curveOffset;
                const cy = (startPt.y + endPt.y) / 2 + ny * curveOffset;

                const labelX = 0.25 * startPt.x + 0.5 * cx + 0.25 * endPt.x;
                const labelY = 0.25 * startPt.y + 0.5 * cy + 0.25 * endPt.y;

                const isEdgeHighlighted = highlightedEdgeIds.has(rel.id);
                const isEdgeHovered = hoveredEdgeId === rel.id;
                const isDimmedByFilter =
                  filterLabel !== 'ALL' &&
                  sourceNode.label !== filterLabel &&
                  targetNode.label !== filterLabel;

                // Keep canvas calm: only label highlighted or hovered edges
                const showLabel =
                  !isDimmedByFilter && (isEdgeHighlighted || isEdgeHovered);

                return {
                  rel,
                  pathD:
                    curveOffset === 0
                      ? `M ${startPt.x} ${startPt.y} L ${endPt.x} ${endPt.y}`
                      : `M ${startPt.x} ${startPt.y} Q ${cx} ${cy} ${endPt.x} ${endPt.y}`,
                  labelX,
                  labelY,
                  isEdgeHighlighted,
                  isEdgeHovered,
                  isDimmedByFilter,
                  showLabel,
                };
              })
              .filter((item): item is NonNullable<typeof item> => item !== null)
              .sort(
                (a, b) =>
                  Number(a.isEdgeHighlighted || a.isEdgeHovered) -
                  Number(b.isEdgeHighlighted || b.isEdgeHovered)
              );

            const placedLabels: Array<{ x: number; y: number; w: number; h: number }> = [];
            const nodeObstacles = nodes.map((n) => {
              const pos = getCoords(n);
              return {
                x: pos.x,
                y: pos.y,
                w: NODE_HALF_W * 2 + 12,
                h: NODE_HALF_H * 2 + 12,
              };
            });

            const denseHighlightedHub = !activeNudge && highlightedEdgeIds.size > 5;
            const candidateOffsets: Array<[number, number]> = [
              [0, 0],
              [0, -22],
              [0, 22],
              [34, 0],
              [-34, 0],
              [34, -22],
              [-34, -22],
              [34, 22],
              [-34, 22],
              [0, -44],
              [0, 44],
              [62, 0],
              [-62, 0],
              [56, -32],
              [-56, -32],
              [56, 32],
              [-56, 32],
            ];

            const labelRects = renderedEdges.map((edge) => {
              if (!edge.showLabel) return null;
              const pillW = Math.max(66, edge.rel.type.length * 6.2 + 16);
              const pillH = 18;

              const hasCollisionAt = (cx: number, cy: number) =>
                placedLabels.some(
                  (other) =>
                    Math.abs(cx - other.x) < (pillW + other.w) / 2 + 6 &&
                    Math.abs(cy - other.y) < (pillH + other.h) / 2 + 5
                ) ||
                nodeObstacles.some(
                  (box) =>
                    Math.abs(cx - box.x) < (pillW + box.w) / 2 &&
                    Math.abs(cy - box.y) < (pillH + box.h) / 2
                );

              let found: { lx: number; ly: number } | null = null;
              for (const [ox, oy] of candidateOffsets) {
                const cx = edge.labelX + ox;
                const cy = edge.labelY + oy;
                if (!hasCollisionAt(cx, cy)) {
                  found = { lx: cx, ly: cy };
                  break;
                }
              }

              // On dense hub selections (>5 highlighted edges), omit non-hovered pills that have no collision-free slot
              if (!found) {
                if (denseHighlightedHub && !edge.isEdgeHovered) return null;
                found = { lx: edge.labelX, ly: edge.labelY };
              }

              placedLabels.push({ x: found.lx, y: found.ly, w: pillW, h: pillH });
              return { lx: found.lx, ly: found.ly, pillW, pillH };
            });

            return (
              <>
                {renderedEdges.map((edge, idx) => {
                  const {
                    rel,
                    pathD,
                    isEdgeHighlighted,
                    isEdgeHovered,
                    isDimmedByFilter,
                  } = edge;
                  const active = isEdgeHighlighted || isEdgeHovered;
                  const isRiskEdge =
                    active &&
                    Boolean(activeNudge) &&
                    (rel.type === 'NEEDS_REVIEW' || rel.type === 'BLOCKS');
                  const strokeColor = isRiskEdge
                    ? isPond
                      ? '#FB923C'
                      : '#C2410C'
                    : isPond
                      ? active
                        ? '#FFFFFF'
                        : 'rgba(246, 255, 251, 0.88)'
                      : active
                        ? '#141518'
                        : '#A8A49B';
                  const opacity = isDimmedByFilter
                    ? 0.14
                    : active
                      ? 1
                      : isPond
                        ? 0.8
                        : 0.36;
                  const pill = labelRects[idx];

                  return (
                    <g
                      key={rel.id}
                      opacity={opacity}
                      onPointerEnter={() => setHoveredEdgeId(rel.id)}
                      onPointerLeave={() =>
                        setHoveredEdgeId((curr) => (curr === rel.id ? null : curr))
                      }
                    >
                      {/* Invisible wider hit target for effortless edge hover */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        className="cursor-pointer"
                      />

                      {/* A shaded trough under the thread keeps it readable over bright caustics */}
                      {isPond && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={
                            isRiskEdge
                              ? 'rgba(124, 45, 18, 0.2)'
                              : 'rgba(6, 40, 34, 0.14)'
                          }
                          strokeWidth={active ? 9 : 7}
                          strokeLinecap="round"
                          className="pointer-events-none"
                        />
                      )}

                      {/* Light scattered into the water under the thread */}
                      {isPond && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={
                            isRiskEdge
                              ? 'rgba(251, 146, 60, 0.22)'
                              : active
                                ? 'rgba(214, 255, 240, 0.3)'
                                : 'rgba(190, 250, 232, 0.14)'
                          }
                          strokeWidth={active ? 7 : 5}
                          strokeLinecap="round"
                          className="pointer-events-none"
                        />
                      )}

                      {/* Base edge stroke */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={active ? 2.1 : 1.25}
                        strokeDasharray={
                          !active &&
                          (rel.type === 'NEEDS_REVIEW' || rel.type === 'BLOCKS')
                            ? '4 3'
                            : 'none'
                        }
                        markerEnd={
                          isRiskEdge
                            ? 'url(#arrow-risk)'
                            : active
                              ? 'url(#arrow-active)'
                              : 'url(#arrow-muted)'
                        }
                      />

                      {/* Live-Patch inspired subtle animated signal pulse along highlighted paths */}
                      {isEdgeHighlighted && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={isRiskEdge ? '#FDBA74' : isPond ? '#A7F3D0' : '#93C5FD'}
                          strokeWidth={1.6}
                          strokeDasharray="4 20"
                          strokeLinecap="round"
                          className="ambient-flow-dash pointer-events-none"
                        />
                      )}

                      {pill && (
                        <g className="pointer-events-none">
                          <rect
                            x={pill.lx - pill.pillW / 2}
                            y={pill.ly - pill.pillH / 2}
                            width={pill.pillW}
                            height={pill.pillH}
                            rx={9}
                            fill={isRiskEdge ? '#C2410C' : isPond ? '#0B2F29' : '#141518'}
                            stroke={isPond ? 'rgba(214, 255, 240, 0.42)' : 'none'}
                            strokeWidth={1}
                          />
                          <text
                            x={pill.lx}
                            y={pill.ly + 3.2}
                            textAnchor="middle"
                            fill="#FFFFFF"
                            fontSize="8.5"
                            fontFamily="IBM Plex Mono, monospace"
                            fontWeight="600"
                            letterSpacing="0.02em"
                          >
                            {rel.type}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </>
            );
          })()}

          {/* Graph Nodes (Live-Patch tactile hardware cards) */}
          {nodes.map((node) => {
            const coords = getCoords(node);
            const style = NODE_STYLE[node.label];
            const isSelected = node.id === inspectorNode?.id;
            const isHighlighted = highlightedNodeIds.has(node.id);
            const isMatchesFilter =
              filterLabel === 'ALL' || node.label === filterLabel;
            const nodeOpacity = !isMatchesFilter
              ? 0.22
              : isHighlighted || isSelected
                ? 1
                : 0.62;
            const isDone = node.properties.status === 'Done';

            return (
              <g
                key={node.id}
                data-node-id={node.id}
                transform={`translate(${coords.x}, ${coords.y})`}
                opacity={nodeOpacity}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!dragStartRef.current.moved) {
                    onSelectNode(node.id, true);
                  }
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragStartRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    moved: false,
                  };
                  setDraggingNodeId(node.id);
                }}
                className="cursor-grab active:cursor-grabbing"
                role="button"
                tabIndex={0}
                aria-label={`${node.label} node: ${node.title}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(node.id, true);
                  }
                }}
              >
                {/* Soft outer focus ring when selected */}
                {isSelected && (
                  <rect
                    x={-NODE_HALF_W - 4}
                    y={-NODE_HALF_H - 4}
                    width={NODE_HALF_W * 2 + 8}
                    height={NODE_HALF_H * 2 + 8}
                    rx={14}
                    fill="none"
                    stroke={isPond ? '#FFFFFF' : '#141518'}
                    strokeWidth={2}
                    strokeOpacity={0.85}
                  />
                )}

                {/* The selected node keeps sending rings across the water */}
                {isPond && isSelected && (
                  <rect
                    x={-NODE_HALF_W - 4}
                    y={-NODE_HALF_H - 4}
                    width={NODE_HALF_W * 2 + 8}
                    height={NODE_HALF_H * 2 + 8}
                    rx={14}
                    fill="none"
                    stroke="#D6FFF0"
                    strokeWidth={1.2}
                    className="ambient-pond-ripple pointer-events-none"
                  />
                )}

                {/* Card body */}
                <rect
                  x={-NODE_HALF_W}
                  y={-NODE_HALF_H}
                  width={NODE_HALF_W * 2}
                  height={NODE_HALF_H * 2}
                  rx={isPond ? 14 : 11}
                  fill={isPond ? 'url(#ambient-pond-node)' : '#FFFFFF'}
                  stroke={
                    isSelected
                      ? style.stroke
                      : isHighlighted
                        ? style.stroke
                        : isPond
                          ? 'rgba(8, 46, 39, 0.3)'
                          : 'rgba(20, 22, 26, 0.14)'
                  }
                  strokeWidth={isSelected ? 1.8 : isHighlighted ? 1.5 : 1}
                  filter={
                    isSelected || isHighlighted
                      ? isPond
                        ? 'url(#ambient-pond-node-shadow-active)'
                        : 'url(#ambient-node-shadow-active)'
                      : isPond
                        ? 'url(#ambient-pond-node-shadow)'
                        : 'url(#ambient-node-shadow)'
                  }
                />

                {/* Light catching the top edge of the glass */}
                {isPond && (
                  <line
                    x1={-NODE_HALF_W + 14}
                    y1={-NODE_HALF_H + 1}
                    x2={NODE_HALF_W - 14}
                    y2={-NODE_HALF_H + 1}
                    stroke="#FFFFFF"
                    strokeWidth={1}
                    strokeOpacity={0.95}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                )}

                {/* Left Hardware Accent Pin */}
                <rect
                  x={-NODE_HALF_W + 6}
                  y={-NODE_HALF_H + 8}
                  width={3.5}
                  height={NODE_HALF_H * 2 - 16}
                  rx={1.75}
                  fill={isDone ? '#059669' : style.stroke}
                />

                {/* Type Chip */}
                <rect
                  x={-NODE_HALF_W + 15}
                  y={-NODE_HALF_H + 7}
                  width={29}
                  height={13}
                  rx={3.5}
                  fill={style.fill}
                />
                <text
                  x={-NODE_HALF_W + 29.5}
                  y={-NODE_HALF_H + 16.5}
                  textAnchor="middle"
                  fill={style.text}
                  fontSize="8"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {style.shortCode}
                </text>

                <text
                  x={-NODE_HALF_W + 49}
                  y={-NODE_HALF_H + 16.5}
                  fill="#767982"
                  fontSize="8.5"
                  fontFamily="Public Sans, sans-serif"
                >
                  {isDone ? 'Done' : node.label}
                </text>

                {/* Primary Node Title */}
                <text
                  x={-NODE_HALF_W + 15}
                  y={6}
                  fill="#141518"
                  fontSize="11"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  {truncateText(node.title, 20)}
                </text>

                {/* Subtle Subtitle */}
                <text
                  x={-NODE_HALF_W + 15}
                  y={19}
                  fill="#767982"
                  fontSize="8.5"
                  fontFamily="Public Sans, sans-serif"
                >
                  {truncateText(node.subtitle, 24)}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Bottom-left subtle canvas legend / hint */}
        <div className={`pointer-events-none absolute bottom-3 left-3 hidden sm:flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[10px] ${isPond ? 'apple-glass-bar text-[#3F544E]' : 'border border-black/[0.06] bg-white/80 text-[#767982] backdrop-blur-sm'}`}>
          <span>Click node to inspect</span>
          <span aria-hidden="true">·</span>
          <span>Drag to arrange</span>
        </div>

        {/* Morph Pill Card — On-Demand Floating Node Inspector (never crushes canvas) */}
        {inspectorNode && (
          <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end">
            <AnimatePresence mode="wait" initial={false}>
              {!inspectorOpen ? (
                <motion.button
                  key="inspector-pill"
                  type="button"
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  onClick={() => onInspectorOpenChange(true)}
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${isPond ? 'apple-glass-bar text-[#15201D]' : 'border border-black/[0.1] bg-white/95 text-[#141518] backdrop-blur-md ambient-popover-shadow hover:border-black/25'}`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: NODE_STYLE[inspectorNode.label].stroke }}
                    aria-hidden="true"
                  />
                  <span className="max-w-[180px] truncate font-semibold">
                    {inspectorNode.title}
                  </span>
                  <span className="font-mono text-[10px] text-[#767982]">
                    Inspect
                  </span>
                  <ChevronUp className="h-3.5 w-3.5 text-[#767982]" aria-hidden="true" />
                </motion.button>
              ) : (
                <motion.aside
                  key="inspector-card"
                  aria-label="Selected node inspector"
                  initial={{ opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className={`w-[348px] max-w-[calc(100vw-40px)] max-h-[380px] flex flex-col overflow-hidden rounded-2xl ${isPond ? 'apple-glass-popover' : 'border border-black/[0.1] bg-white/[0.97] backdrop-blur-md ambient-popover-shadow'}`}
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-black/[0.07] px-4 py-3 shrink-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                          style={{
                            backgroundColor: NODE_STYLE[inspectorNode.label].fill,
                            color: NODE_STYLE[inspectorNode.label].text,
                          }}
                        >
                          :{inspectorNode.label}
                        </span>
                        <span className="truncate font-mono text-[10px] text-[#767982]">
                          {inspectorNode.id}
                        </span>
                      </div>
                      <h3
                        className="mt-1 truncate font-display text-sm font-bold text-[#141518]"
                        title={inspectorNode.title}
                      >
                        {inspectorNode.title}
                      </h3>
                      <p
                        className="truncate text-[11px] text-[#6F727A]"
                        title={inspectorNode.subtitle}
                      >
                        {inspectorNode.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Collapse node inspector"
                      onClick={() => onInspectorOpenChange(false)}
                      className="rounded-lg p-1.5 text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] transition-colors cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Card Body */}
                  <div className="flex-1 overflow-y-auto ambient-scroll px-4 py-3 space-y-3">
                    {inspectorEntries.excerpt && (
                      <p className="rounded-xl border border-black/[0.06] bg-[#FAF9F6] px-3 py-2 text-[11.5px] leading-relaxed text-[#4B4E57]">
                        {inspectorEntries.excerpt}
                      </p>
                    )}

                    {/* Connected Neighbors */}
                    {neighborhood && neighborhood.relationships.length > 0 && (
                      <div>
                        <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.11em] text-[#767982]">
                          Connected ({neighborhood.relationships.length})
                        </div>
                        <div className="mt-1.5 space-y-1">
                          {neighborhood.relationships.map((rel) => {
                            const isOutgoing = rel.source === inspectorNode.id;
                            const otherId = isOutgoing ? rel.target : rel.source;
                            const otherNode = nodes.find((n) => n.id === otherId);
                            if (!otherNode) return null;
                            return (
                              <button
                                key={rel.id}
                                type="button"
                                onClick={() => onSelectNode(otherNode.id, true)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-black/[0.06] bg-[#FAF9F6] px-2.5 py-1.5 text-left text-[11px] hover:border-[#141518]/25 hover:bg-white transition-colors cursor-pointer"
                              >
                                <span className="font-mono text-[10px] text-[#6F727A] whitespace-nowrap">
                                  {isOutgoing
                                    ? `—[:${rel.type}]→`
                                    : `←[:${rel.type}]—`}
                                </span>
                                <span className="inline-flex items-center gap-1 min-w-0 font-medium text-[#141518]">
                                  <span className="truncate">{otherNode.title}</span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-45" aria-hidden="true" />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Node Properties */}
                    {inspectorEntries.meta.length > 0 && (
                      <div>
                        <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.11em] text-[#767982]">
                          Properties
                        </div>
                        <dl className="mt-1.5 rounded-xl border border-black/[0.06] bg-[#FAF9F6] px-2.5 py-2 space-y-1">
                          {inspectorEntries.meta.map(([key, value]) => (
                            <div
                              key={key}
                              className="flex items-baseline justify-between gap-3 text-[11px]"
                            >
                              <dt className="font-mono text-[10px] text-[#767982] shrink-0">
                                {key}
                              </dt>
                              <dd
                                className="font-mono text-[10.5px] text-[#141518] text-right truncate tabular-nums"
                                title={value}
                              >
                                {value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </section>
  );
};
