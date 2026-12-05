import React, { useState } from 'react';
import {
  Maximize2,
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

interface ContextGraphPanelProps {
  nodes: GraphNode[];
  relationships: GraphRelationship[];
  selectedNodeId: string;
  activeNudge: ProactiveNudge | null;
  neighborhood: GraphNeighborhood | null;
  onSelectNode: (nodeId: string) => void;
  onClearNudgeFocus: () => void;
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
    fill: '#E0F2FE',
    stroke: '#0284C7',
    text: '#075985',
    shortCode: 'DOC',
  },
  Person: {
    fill: '#F3E8FF',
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
    fill: '#DCFCE7',
    stroke: '#16A34A',
    text: '#166534',
    shortCode: 'PRJ',
  },
};

const ALL_LABELS: NodeLabel[] = ['Event', 'Document', 'Person', 'Task', 'Project'];

export const ContextGraphPanel: React.FC<ContextGraphPanelProps> = ({
  nodes,
  relationships,
  selectedNodeId,
  activeNudge,
  neighborhood,
  onSelectNode,
  onClearNudgeFocus,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [filterLabel, setFilterLabel] = useState<NodeLabel | 'ALL'>('ALL');
  const [nodePositions, setNodePositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);

  const getCoords = (node: GraphNode) => {
    return nodePositions[node.id] ?? { x: node.x, y: node.y };
  };

  // Determine which nodes and relationships are highlighted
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

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingNodeId) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const viewBoxWidth = 760 / zoom;
    const viewBoxHeight = 440 / zoom;
    const offsetX = (760 - viewBoxWidth) / 2;
    const offsetY = (440 - viewBoxHeight) / 2;

    const rawX =
      offsetX + ((e.clientX - rect.left) / rect.width) * viewBoxWidth;
    const rawY =
      offsetY + ((e.clientY - rect.top) / rect.height) * viewBoxHeight;

    const clampedX = Math.max(75, Math.min(685, Math.round(rawX)));
    const clampedY = Math.max(45, Math.min(395, Math.round(rawY)));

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

  const viewBoxWidth = 760 / zoom;
  const viewBoxHeight = 440 / zoom;
  const viewBoxX = (760 - viewBoxWidth) / 2;
  const viewBoxY = (440 - viewBoxHeight) / 2;

  const inspectorNode =
    neighborhood?.centerNode ??
    nodes.find((n) => n.id === selectedNodeId) ??
    nodes[0];

  return (
    <section
      aria-labelledby="context-graph-heading"
      className="flex flex-col h-full bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Top Header & Graph Filter Controls */}
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="context-graph-heading"
              className="text-base font-semibold text-slate-900 font-display"
            >
              Connected Context Graph
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              <span>{nodes.length} nodes</span>
              <span aria-hidden="true"> · </span>
              <span>{relationships.length} typed edges</span>
              <span aria-hidden="true"> · </span>
              <span>
                {activeNudge
                  ? `Highlighting nudge path (${activeNudge.relatedNodeIds.length} nodes)`
                  : `Inspecting 1-hop neighborhood of ${inspectorNode?.title}`}
              </span>
            </p>
          </div>

          {/* Zoom & Reset Toolbar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in graph"
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out graph"
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              Reset View
            </button>
          </div>
        </div>

        {/* Node Label Filter Buttons */}
        <div
          role="group"
          aria-label="Filter graph by entity label"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setFilterLabel('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filterLabel === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            All Labels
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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span
                  className="font-mono text-[10px] font-semibold"
                  style={{ color: isActive ? '#FFFFFF' : style.stroke }}
                >
                  {style.shortCode}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive SVG Graph Canvas */}
      <div className="relative flex-1 min-h-[290px] bg-[#F8FAFC] select-none overflow-hidden">
        <svg
          data-testid="context-graph-svg"
          viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
          className="w-full h-full"
          onPointerMove={handleSvgPointerMove}
          onPointerUp={() => setDraggingNodeId(null)}
          onPointerLeave={() => setDraggingNodeId(null)}
        >
          <defs>
            <pattern
              id="ambient-grid"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1" fill="#CBD5E1" opacity="0.65" />
            </pattern>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F172A" />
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
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
            </marker>
          </defs>

          <rect
            x={viewBoxX}
            y={viewBoxY}
            width={viewBoxWidth}
            height={viewBoxHeight}
            fill="url(#ambient-grid)"
          />

          {/* Relationships / Edges */}
          {relationships.map((rel) => {
            const sourceNode = nodes.find((n) => n.id === rel.source);
            const targetNode = nodes.find((n) => n.id === rel.target);
            if (!sourceNode || !targetNode) return null;

            const s = getCoords(sourceNode);
            const t = getCoords(targetNode);
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.hypot(dx, dy) || 1;

            // Shorten line endpoints so arrowheads touch the node boundary cleanly
            const startPadding = 34;
            const endPadding = 40;
            const x1 = s.x + (dx / dist) * startPadding;
            const y1 = s.y + (dy / dist) * startPadding;
            const x2 = t.x - (dx / dist) * endPadding;
            const y2 = t.y - (dy / dist) * endPadding;

            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;

            const isEdgeHighlighted = highlightedEdgeIds.has(rel.id);
            const isDimmedByFilter =
              filterLabel !== 'ALL' &&
              sourceNode.label !== filterLabel &&
              targetNode.label !== filterLabel;

            const strokeColor = isEdgeHighlighted ? '#0F172A' : '#94A3B8';
            const opacity = isDimmedByFilter
              ? 0.2
              : isEdgeHighlighted
              ? 1
              : 0.45;

            return (
              <g key={rel.id} opacity={opacity}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={isEdgeHighlighted ? 2.25 : 1.4}
                  strokeDasharray={
                    rel.type === 'NEEDS_REVIEW' || rel.type === 'BLOCKS'
                      ? isEdgeHighlighted
                        ? 'none'
                        : '4 3'
                      : 'none'
                  }
                  markerEnd={
                    isEdgeHighlighted ? 'url(#arrow-active)' : 'url(#arrow-muted)'
                  }
                />
                <rect
                  x={midX - 46}
                  y={midY - 9}
                  width={92}
                  height={18}
                  rx={4}
                  fill={isEdgeHighlighted ? '#0F172A' : '#FFFFFF'}
                  stroke={isEdgeHighlighted ? '#0F172A' : '#CBD5E1'}
                  strokeWidth={1}
                />
                <text
                  x={midX}
                  y={midY + 3.5}
                  textAnchor="middle"
                  fill={isEdgeHighlighted ? '#FFFFFF' : '#475569'}
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight={isEdgeHighlighted ? '600' : '500'}
                >
                  {rel.type}
                </text>
              </g>
            );
          })}

          {/* Graph Nodes */}
          {nodes.map((node) => {
            const coords = getCoords(node);
            const style = NODE_STYLE[node.label];
            const isSelected = node.id === inspectorNode?.id;
            const isHighlighted = highlightedNodeIds.has(node.id);
            const isMatchesFilter =
              filterLabel === 'ALL' || node.label === filterLabel;
            const nodeOpacity = !isMatchesFilter
              ? 0.25
              : isHighlighted || isSelected
              ? 1
              : 0.55;

            return (
              <g
                key={node.id}
                transform={`translate(${coords.x}, ${coords.y})`}
                opacity={nodeOpacity}
                onClick={() => onSelectNode(node.id)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingNodeId(node.id);
                  onSelectNode(node.id);
                }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`${node.label} node: ${node.title}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(node.id);
                  }
                }}
              >
                {/* Outer focus ring when selected */}
                {isSelected && (
                  <rect
                    x={-76}
                    y={-28}
                    width={152}
                    height={56}
                    rx={12}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth={2.5}
                  />
                )}

                {/* Node body */}
                <rect
                  x={-72}
                  y={-24}
                  width={144}
                  height={48}
                  rx={9}
                  fill="#FFFFFF"
                  stroke={isSelected || isHighlighted ? style.stroke : '#CBD5E1'}
                  strokeWidth={isSelected ? 2.2 : isHighlighted ? 1.8 : 1.2}
                />

                {/* Top label header strip inside node */}
                <rect
                  x={-64}
                  y={-17}
                  width={32}
                  height={14}
                  rx={3}
                  fill={style.fill}
                />
                <text
                  x={-48}
                  y={-7.5}
                  textAnchor="middle"
                  fill={style.text}
                  fontSize="8.5"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {style.shortCode}
                </text>

                <text
                  x={-26}
                  y={-7.5}
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="Public Sans, sans-serif"
                >
                  {node.label}
                </text>

                {/* Primary Node Title */}
                <text
                  x={-64}
                  y={11}
                  fill="#0F172A"
                  fontSize="11"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  {node.title.length > 20
                    ? `${node.title.slice(0, 19)}…`
                    : node.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Node Inspector Drawer */}
      {inspectorNode && (
        <div
          aria-label="Selected node inspector drawer"
          className="p-4 bg-white border-t border-slate-200 shrink-0 space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-800">
                  (:{inspectorNode.label})
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{inspectorNode.id}</span>
                <span aria-hidden="true">·</span>
                <span>{inspectorNode.subtitle}</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 font-display mt-0.5">
                {inspectorNode.title}
              </h3>
            </div>

            {/* Quick Neighbor Traversal Buttons */}
            {neighborhood && neighborhood.connectedNodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500">Connected:</span>
                {neighborhood.connectedNodes.map((neighbor) => (
                  <button
                    key={neighbor.id}
                    type="button"
                    onClick={() => onSelectNode(neighbor.id)}
                    className="px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {neighbor.title}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Property Table & Active Relationships */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {/* Node Properties */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                Node Properties
              </div>
              <dl className="space-y-1 text-xs">
                {Object.entries(inspectorNode.properties).map(([key, value]) => (
                  <div
                    key={key}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <dt className="font-mono text-[11px] text-slate-500 shrink-0">
                      {key}
                    </dt>
                    <dd className="font-mono text-[11px] text-slate-900 text-right truncate tabular-nums">
                      {String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Incident Relationships */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              <div className="text-xs font-medium text-slate-700 mb-1.5 tabular-nums">
                Graph Edges ({neighborhood?.relationships.length ?? 0})
              </div>
              <div className="space-y-1.5 max-h-24 overflow-y-auto">
                {neighborhood?.relationships.map((rel) => {
                  const isOutgoing = rel.source === inspectorNode.id;
                  const otherNodeId = isOutgoing ? rel.target : rel.source;
                  const otherNode = nodes.find((n) => n.id === otherNodeId);
                  return (
                    <div
                      key={rel.id}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-mono text-slate-700 whitespace-nowrap">
                        {isOutgoing
                          ? `—[:${rel.type}]→`
                          : `←[:${rel.type}]—`}
                      </span>
                      {otherNode && (
                        <button
                          type="button"
                          onClick={() => onSelectNode(otherNode.id)}
                          className="font-medium text-slate-900 hover:underline truncate text-right cursor-pointer"
                        >
                          {otherNode.title}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
