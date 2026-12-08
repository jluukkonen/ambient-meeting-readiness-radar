import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileText,
  Loader2,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  EvidenceItem,
  ExtractionType,
  GraphNode,
  PriorityLevel,
  ProactiveNudge,
} from '../data/mockGraphService';

interface NudgeFeedProps {
  nudges: ProactiveNudge[];
  isLoading?: boolean;
  selectedMeeting: GraphNode | null;
  selectedNudgeId: string | null;
  dismissedIds: Set<string>;
  resolvingNudgeId: string | null;
  recentlyResolvedIds: Set<string>;
  onInspectNudge: (nudge: ProactiveNudge) => void;
  onResolveNudge: (nudge: ProactiveNudge) => Promise<void>;
  onDismissNudge: (nudgeId: string) => void;
  onRestoreDismissed: () => void;
  onAskAssistant: (nudge: ProactiveNudge) => void;
  onSelectNodeFromTrace: (nodeId: string, nudgeId: string) => void;
  onResetDemoGraph?: () => Promise<void>;
}

const PRIORITY_BADGE: Record<
  PriorityLevel,
  { dot: string; text: string; label: string; border: string }
> = {
  High: {
    dot: 'bg-[#C2410C]',
    text: 'text-[#B91C1C]',
    label: 'High Risk',
    border: 'border-orange-200/80 bg-orange-50/70',
  },
  Medium: {
    dot: 'bg-[#D97706]',
    text: 'text-[#B45309]',
    label: 'Attention',
    border: 'border-amber-200/80 bg-amber-50/70',
  },
  Low: {
    dot: 'bg-[#6F727A]',
    text: 'text-[#555861]',
    label: 'Context',
    border: 'border-black/10 bg-[#F5F4F0]',
  },
};

const PROVENANCE_STYLE: Record<ExtractionType, string> = {
  explicit: 'border-black/[0.09] bg-white text-[#4B4E57]',
  extracted: 'border-sky-700/15 bg-sky-50/90 text-sky-800',
  inferred: 'border-violet-700/15 bg-violet-50/90 text-violet-800',
};

const NODE_DOT_COLOR: Record<string, string> = {
  Event: 'bg-amber-500',
  Document: 'bg-blue-600',
  Person: 'bg-violet-600',
  Task: 'bg-red-600',
  Project: 'bg-emerald-600',
};

function shortenSourceFile(sourceFile: string): string {
  const parts = sourceFile.split('/');
  if (parts.length <= 2) return sourceFile;
  return '…/' + parts.slice(-2).join('/');
}

function deriveFallbackEvidence(nudge: ProactiveNudge): EvidenceItem[] {
  return nudge.pathTraceSteps.slice(0, 3).map((step) => ({
    label: `${step.nodeLabel} linked in context`,
    detail: step.nodeTitle,
    sourceFile: 'ambient.rl',
    provenance: 'explicit' as ExtractionType,
    nodeId: step.nodeId,
  }));
}

export const NudgeFeed: React.FC<NudgeFeedProps> = ({
  nudges,
  isLoading = false,
  selectedMeeting,
  selectedNudgeId,
  dismissedIds,
  resolvingNudgeId,
  recentlyResolvedIds,
  onInspectNudge,
  onResolveNudge,
  onDismissNudge,
  onRestoreDismissed,
  onAskAssistant,
  onSelectNodeFromTrace,
  onResetDemoGraph,
}) => {
  const [filterMode, setFilterMode] = useState<'active' | 'high' | 'dismissed'>('active');
  const [openCypherIds, setOpenCypherIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  const cypherRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const prevNudgeCountRef = useRef<number>(nudges.length);

  useEffect(() => {
    if (dismissedIds.size === 0 && filterMode === 'dismissed') {
      setFilterMode('active');
    }
  }, [dismissedIds.size, filterMode]);

  useEffect(() => {
    if (nudges.length < prevNudgeCountRef.current && railScrollRef.current) {
      railScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    prevNudgeCountRef.current = nudges.length;
  }, [nudges.length]);

  const toggleCypher = (nudge: ProactiveNudge, event: React.MouseEvent) => {
    event.stopPropagation();
    const willOpen = !openCypherIds.has(nudge.id);
    setOpenCypherIds((prev) => {
      const next = new Set(prev);
      if (next.has(nudge.id)) {
        next.delete(nudge.id);
      } else {
        next.add(nudge.id);
      }
      return next;
    });
    if (willOpen) {
      onInspectNudge(nudge);
      window.setTimeout(() => {
        cypherRefs.current[nudge.id]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }, 220);
    }
  };

  const handleCopyCypher = async (nudge: ProactiveNudge, event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(nudge.cypherPattern);
      setCopiedId(nudge.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === nudge.id ? null : curr));
      }, 1600);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const activeNudges = useMemo(
    () => nudges.filter((n) => !dismissedIds.has(n.id)),
    [nudges, dismissedIds]
  );

  const highCount = useMemo(
    () => activeNudges.filter((n) => n.priority === 'High').length,
    [activeNudges]
  );

  const visibleNudges = useMemo(() => {
    return nudges.filter((n) => {
      const isDismissed = dismissedIds.has(n.id);
      if (filterMode === 'dismissed') return isDismissed;
      if (isDismissed) return false;
      if (filterMode === 'high') return n.priority === 'High';
      return true;
    });
  }, [nudges, dismissedIds, filterMode]);

  const meetingMeta = useMemo(() => {
    if (!selectedMeeting) {
      return {
        eyebrow: 'Meeting Readiness Brief',
        title: 'All Upcoming Meetings',
        subtitle:
          activeNudges.length > 0
            ? 'Live temporal & multi-hop risks detected in your local graph.'
            : 'No unresolved readiness risks across your upcoming schedule.',
      };
    }
    const rawStartsIn =
      typeof selectedMeeting.properties.startsIn === 'string'
        ? selectedMeeting.properties.startsIn.trim()
        : null;
    const isIsoLike = Boolean(rawStartsIn && /^\d{4}-\d{2}-\d{2}T/.test(rawStartsIn));
    const startsIn = rawStartsIn
      ? isIsoLike
        ? new Date(rawStartsIn).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })
        : `Starts in ${rawStartsIn}`
      : null;
    return {
      eyebrow: startsIn ?? 'Focused Meeting',
      title: selectedMeeting.title,
      subtitle: selectedMeeting.subtitle,
    };
  }, [selectedMeeting, activeNudges.length]);

  return (
    <section
      aria-labelledby="readiness-brief-heading"
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white ambient-card-shadow"
    >
      {/* Anchored Meeting Header */}
      <div className="shrink-0 border-b border-black/[0.07] px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
              {selectedMeeting && (
                <Calendar className="h-3 w-3 text-[#D97706]" aria-hidden="true" />
              )}
              <span>{meetingMeta.eyebrow}</span>
            </div>
            <h2
              id="readiness-brief-heading"
              className="mt-0.5 truncate font-display text-[17px] font-bold tracking-[-0.02em] text-[#141518]"
              title={meetingMeta.title}
            >
              {meetingMeta.title}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#6F727A]" title={meetingMeta.subtitle}>
              {meetingMeta.subtitle}
            </p>
          </div>

          <div className="shrink-0 pt-0.5">
            {activeNudges.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/90 bg-orange-50/90 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#C2410C] tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C2410C]" aria-hidden="true" />
                {activeNudges.length} {activeNudges.length === 1 ? 'risk' : 'risks'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/15 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Ready
              </span>
            )}
          </div>
        </div>

        {/* Compact Filter Bar */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter readiness risks"
            className="inline-flex items-center gap-0.5 rounded-full bg-[#F5F4F0] p-0.5 border border-black/[0.06]"
          >
            {(
              [
                { id: 'active', label: `All (${activeNudges.length})` },
                { id: 'high', label: `High (${highCount})` },
                ...(dismissedIds.size > 0
                  ? [{ id: 'dismissed' as const, label: `Dismissed (${dismissedIds.size})` }]
                  : []),
              ] as Array<{ id: 'active' | 'high' | 'dismissed'; label: string }>
            ).map((tab) => {
              const isCurrent = filterMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`relative rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                    isCurrent
                      ? 'bg-white text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.06)]'
                      : 'text-[#6F727A] hover:text-[#141518]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {dismissedIds.size > 0 && (
            <button
              type="button"
              onClick={() => {
                onRestoreDismissed();
                setFilterMode('active');
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6F727A] hover:text-[#141518] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Restore
            </button>
          )}
        </div>
      </div>

      {/* Risk Card Stack */}
      <div
        ref={railScrollRef}
        className="flex-1 overflow-y-auto ambient-scroll bg-[#F7F6F2]/60 p-3 space-y-3"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {isLoading ? (
            <motion.div
              key="loading-readiness"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-3"
            >
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-3 animate-pulse"
                >
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-20 rounded-full bg-[#ECEAE4]" />
                    <div className="h-4 w-28 rounded-full bg-[#F5F4F0]" />
                  </div>
                  <div className="h-4 w-4/5 rounded bg-[#ECEAE4]" />
                  <div className="h-3 w-full rounded bg-[#F5F4F0]" />
                  <div className="h-20 w-full rounded-xl bg-[#FAF9F6]" />
                </div>
              ))}
            </motion.div>
          ) : visibleNudges.length === 0 ? (
            <motion.div
              key="empty-readiness"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-2xl border border-emerald-700/15 bg-white p-6 text-center ambient-card-shadow"
            >
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-700/15">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-3 font-display text-sm font-semibold text-[#141518]">
                {filterMode === 'dismissed'
                  ? 'No dismissed items'
                  : filterMode === 'high'
                    ? 'No high-risk blockers remaining'
                    : selectedMeeting
                      ? `All clear for ${selectedMeeting.title}`
                      : 'Meeting readiness is clear'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#6F727A]">
                {filterMode === 'active'
                  ? 'Every detected feedback lag, missing agenda, and blocker in Relate has been resolved.'
                  : 'Switch filters to inspect remaining items or explore the live context graph.'}
              </p>
              {filterMode === 'active' && onResetDemoGraph && nudges.length === 0 && (
                <button
                  type="button"
                  onClick={() => void onResetDemoGraph()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-black/12 bg-[#FAF9F6] px-3.5 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#ECEAE4] transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Restore Demo Risks
                </button>
              )}
            </motion.div>
          ) : (
            visibleNudges.map((nudge) => {
              const isSelected = selectedNudgeId === nudge.id;
              const isCypherOpen = openCypherIds.has(nudge.id);
              const isDismissed = dismissedIds.has(nudge.id);
              const isResolving = resolvingNudgeId === nudge.id;
              const isResolvedFlash = recentlyResolvedIds.has(nudge.id);
              const priorityStyle = PRIORITY_BADGE[nudge.priority];
              const evidenceList =
                nudge.evidence && nudge.evidence.length > 0
                  ? nudge.evidence
                  : deriveFallbackEvidence(nudge);

              return (
                <motion.article
                  key={nudge.id}
                  layout
                  initial={{ opacity: 0, y: 10, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.96, transition: { duration: 0.22 } }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  onClick={() => onInspectNudge(nudge)}
                  className={`group relative rounded-2xl border p-4 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#141518]/30 bg-white shadow-[0_2px_10px_rgba(20,22,26,0.08),0_0_0_1px_rgba(20,22,26,0.08)]'
                      : 'border-black/[0.08] bg-white/95 hover:border-black/20 hover:bg-white'
                  }`}
                >
                  {/* Top Metadata Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] ${priorityStyle.border} ${priorityStyle.text}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${priorityStyle.dot}`}
                          aria-hidden="true"
                        />
                        {priorityStyle.label}
                      </span>

                      {!selectedMeeting && nudge.meetingTitle && (
                        <span className="inline-flex max-w-[170px] items-center gap-1 truncate rounded-full bg-[#F5F4F0] px-2 py-0.5 text-[10px] font-medium text-[#4B4E57]">
                          <Calendar className="h-2.5 w-2.5 shrink-0 text-[#767982]" aria-hidden="true" />
                          <span className="truncate">{nudge.meetingTitle}</span>
                        </span>
                      )}
                    </div>

                    {isSelected && (
                      <span className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#141518]">
                        Focused
                      </span>
                    )}
                  </div>

                  {/* Human-Readable Title & Summary */}
                  <h3 className="mt-2.5 font-display text-[14.5px] font-semibold leading-snug tracking-[-0.01em] text-[#141518]">
                    {nudge.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#555861]">
                    {nudge.suggestion}
                  </p>

                  {/* Structured Evidence Rows */}
                  <div className="mt-3 rounded-xl border border-black/[0.06] bg-[#FAF9F6] p-2 space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.11em] text-[#767982]">
                        Evidence ({evidenceList.length})
                      </span>
                      <span className="font-mono text-[9.5px] text-[#8E919A]">
                        click row to locate
                      </span>
                    </div>
                    {evidenceList.map((item, idx) => {
                      const clickable = Boolean(item.nodeId);
                      return (
                        <div
                          key={`${nudge.id}-ev-${idx}`}
                          role={clickable ? 'button' : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          onClick={(event) => {
                            if (!item.nodeId) return;
                            event.stopPropagation();
                            onSelectNodeFromTrace(item.nodeId, nudge.id);
                          }}
                          onKeyDown={(event) => {
                            if (
                              clickable &&
                              item.nodeId &&
                              (event.key === 'Enter' || event.key === ' ')
                            ) {
                              event.preventDefault();
                              event.stopPropagation();
                              onSelectNodeFromTrace(item.nodeId, nudge.id);
                            }
                          }}
                          className={`rounded-lg border border-black/[0.05] bg-white px-2.5 py-2 transition-colors ${
                            clickable
                              ? 'hover:border-[#141518]/25 hover:bg-[#FCFBF8] cursor-pointer'
                              : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[11.5px] font-medium leading-snug text-[#141518]">
                              {item.label}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-1.5 py-0.2 font-mono text-[9.5px] font-medium ${PROVENANCE_STYLE[item.provenance]}`}
                            >
                              {item.provenance}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[#555861]">
                            {item.detail}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#767982]">
                            <span
                              className="inline-flex items-center gap-1 truncate max-w-[210px]"
                              title={item.sourceFile}
                            >
                              <FileText className="h-2.5 w-2.5 shrink-0 opacity-75" aria-hidden="true" />
                              <span className="truncate">
                                {shortenSourceFile(item.sourceFile)}
                              </span>
                            </span>
                            {item.timestamp && (
                              <span className="shrink-0 tabular-nums text-[#555861]">
                                {item.timestamp}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Compact Interactive Path Trail (Step-Path inspired) */}
                  {nudge.pathTraceSteps.length > 0 && (
                    <div
                      onClick={(event) => event.stopPropagation()}
                      className="mt-3 flex flex-wrap items-center gap-1"
                      aria-label="Graph path trail"
                    >
                      {nudge.pathTraceSteps.map((step, idx) => (
                        <React.Fragment key={`${nudge.id}-step-${step.nodeId}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => onSelectNodeFromTrace(step.nodeId, nudge.id)}
                            title={`${step.nodeLabel}: ${step.nodeTitle}`}
                            className="inline-flex max-w-[140px] items-center gap-1 rounded-md border border-black/[0.08] bg-[#F5F4F0]/80 px-1.5 py-0.5 text-[10.5px] font-medium text-[#141518] hover:border-[#141518]/35 hover:bg-white transition-colors cursor-pointer"
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                NODE_DOT_COLOR[step.nodeLabel] ?? 'bg-stone-500'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{step.nodeTitle}</span>
                          </button>
                          {idx < nudge.pathTraceSteps.length - 1 && (
                            <span
                              className="inline-flex items-center gap-0.5 font-mono text-[9px] text-[#8E919A]"
                              title={step.viaRelationship ?? 'connected'}
                            >
                              <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {/* Primary Action Row: Relay-inspired Resolution Button + Progressive Disclosure */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3">
                    {nudge.resolutionAction && !isDismissed ? (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        disabled={Boolean(resolvingNudgeId)}
                        onClick={(event) => {
                          event.stopPropagation();
                          void onResolveNudge(nudge);
                        }}
                        className={`relative inline-flex items-center gap-1.5 overflow-hidden rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap cursor-pointer disabled:cursor-wait ${
                          isResolvedFlash
                            ? 'bg-emerald-700 text-white shadow-xs'
                            : isResolving
                              ? 'bg-[#2C2F36] text-white'
                              : isSelected
                                ? 'bg-[#141518] text-white hover:bg-[#26282E] shadow-xs'
                                : 'border border-black/15 bg-[#F5F4F0] text-[#141518] hover:border-[#141518] hover:bg-[#141518] hover:text-white'
                        }`}
                      >
                        {isResolvedFlash ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Resolved in Relate</span>
                          </>
                        ) : isResolving ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                            <span>Updating Relate…</span>
                          </>
                        ) : (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{nudge.resolutionAction.label}</span>
                          </>
                        )}
                      </motion.button>
                    ) : (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onInspectNudge(nudge);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#272930] transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Focus in Graph
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-expanded={isCypherOpen}
                        onClick={(event) => toggleCypher(nudge, event)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          isCypherOpen
                            ? 'bg-[#10151E] text-sky-200'
                            : 'text-[#6F727A] hover:bg-[#F5F4F0] hover:text-[#141518]'
                        }`}
                      >
                        <Code2 className="h-3 w-3" aria-hidden="true" />
                        <span>{isCypherOpen ? 'Hide Cypher' : 'Inspect Cypher'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onAskAssistant(nudge);
                        }}
                        title="Ask Ambient about this risk"
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[#6F727A] hover:bg-[#F5F4F0] hover:text-[#141518] transition-colors cursor-pointer"
                      >
                        <MessageSquareText className="h-3 w-3" aria-hidden="true" />
                        <span>Ask</span>
                      </button>

                      {!isDismissed && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDismissNudge(nudge.id);
                          }}
                          aria-label={`Dismiss ${nudge.title}`}
                          className="rounded-full px-2 py-1 text-[11px] font-medium text-[#8E919A] hover:bg-[#F5F4F0] hover:text-[#4B4E57] transition-colors cursor-pointer"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progressive Disclosure: Blueprint Cypher View (Closed by Default) */}
                  <AnimatePresence initial={false}>
                    {isCypherOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        onClick={(event) => event.stopPropagation()}
                        className="overflow-hidden"
                      >
                        <div
                          ref={(el) => {
                            cypherRefs.current[nudge.id] = el;
                          }}
                          className="mt-3 rounded-xl border border-slate-800 ambient-blueprint p-3 text-slate-200"
                        >
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-sky-300/90">
                              Relate Cypher Blueprint
                            </span>
                            <button
                              type="button"
                              onClick={(event) => void handleCopyCypher(nudge, event)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer"
                            >
                              {copiedId === nudge.id ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
                                  <span className="text-emerald-300">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-sky-100/95">
                            {nudge.cypherPattern}
                          </pre>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.article>
              );
            })
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
