import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import {
  ProactiveNudge,
  PriorityLevel,
} from '../data/mockGraphService';

interface NudgeFeedProps {
  nudges: ProactiveNudge[];
  selectedNudgeId: string | null;
  dismissedIds: Set<string>;
  onInspectNudge: (nudge: ProactiveNudge) => void;
  onDismissNudge: (nudgeId: string) => void;
  onRestoreDismissed: () => void;
  onAskAssistant: (nudge: ProactiveNudge) => void;
  onSelectNodeFromTrace: (nodeId: string, nudgeId: string) => void;
}

const PRIORITY_TEXT_STYLE: Record<PriorityLevel, string> = {
  High: 'text-red-700 font-semibold',
  Medium: 'text-amber-700 font-semibold',
  Low: 'text-slate-600 font-medium',
};

export const NudgeFeed: React.FC<NudgeFeedProps> = ({
  nudges,
  selectedNudgeId,
  dismissedIds,
  onInspectNudge,
  onDismissNudge,
  onRestoreDismissed,
  onAskAssistant,
  onSelectNodeFromTrace,
}) => {
  const [filterMode, setFilterMode] = useState<'active' | 'high' | 'dismissed'>('active');
  const [expandedTraceIds, setExpandedTraceIds] = useState<Set<string>>(
    () => new Set(nudges[0] ? [nudges[0].id] : [])
  );

  useEffect(() => {
    if (nudges[0]) {
      setExpandedTraceIds(new Set([nudges[0].id]));
    }
  }, [nudges]);

  const toggleTrace = (nudgeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedTraceIds((prev) => {
      const next = new Set(prev);
      if (next.has(nudgeId)) {
        next.delete(nudgeId);
      } else {
        next.add(nudgeId);
      }
      return next;
    });
  };

  const activeNudges = nudges.filter((n) => !dismissedIds.has(n.id));
  const visibleNudges = nudges.filter((n) => {
    const isDismissed = dismissedIds.has(n.id);
    if (filterMode === 'dismissed') return isDismissed;
    if (isDismissed) return false;
    if (filterMode === 'high') return n.priority === 'High';
    return true;
  });

  return (
    <section
      aria-labelledby="proactive-nudges-heading"
      className="flex flex-col h-full bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Column Header */}
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h2
              id="proactive-nudges-heading"
              className="text-base font-semibold text-slate-900 font-display"
            >
              Proactive Nudges
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              <span>{activeNudges.length} active</span>
              <span aria-hidden="true"> · </span>
              <span>{dismissedIds.size} dismissed</span>
              <span aria-hidden="true"> · </span>
              <span>Local-First Context Graph</span>
            </p>
          </div>
          {dismissedIds.size > 0 && (
            <button
              type="button"
              onClick={onRestoreDismissed}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Restore ({dismissedIds.size})
            </button>
          )}
        </div>

        {/* Interactive Filter Segmented Control */}
        <div
          role="group"
          aria-label="Filter proactive nudges"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            onClick={() => setFilterMode('active')}
            className={`flex-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              filterMode === 'active'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Active ({activeNudges.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('high')}
            className={`flex-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              filterMode === 'high'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            High Priority (
            {activeNudges.filter((n) => n.priority === 'High').length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('dismissed')}
            className={`flex-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              filterMode === 'dismissed'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dismissed ({dismissedIds.size})
          </button>
        </div>
      </div>

      {/* Nudge Feed List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
        {visibleNudges.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {filterMode === 'dismissed'
                ? 'No dismissed nudges in this scenario.'
                : 'All proactive nudges in this view have been resolved.'}
            </p>
            <p className="text-xs text-slate-500">
              Ambient continuously evaluates local files, events, tasks, and notes for new cross-context changes.
            </p>
            {dismissedIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  onRestoreDismissed();
                  setFilterMode('active');
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Restore Dismissed Nudges
              </button>
            )}
          </div>
        ) : (
          visibleNudges.map((nudge) => {
            const isSelected = selectedNudgeId === nudge.id;
            const isTraceExpanded = expandedTraceIds.has(nudge.id);
            const isDismissed = dismissedIds.has(nudge.id);

            return (
              <article
                key={nudge.id}
                onClick={() => onInspectNudge(nudge)}
                className={`p-4 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-100/90'
                    : 'bg-white hover:bg-slate-50'
                }`}
              >
                {/* Unboxed metadata header */}
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5 tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <span className={PRIORITY_TEXT_STYLE[nudge.priority]}>
                      {nudge.priority} Priority
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Detected {nudge.detectedAt}</span>
                    <span aria-hidden="true">·</span>
                    <span>{nudge.pathTraceSteps.length} linked nodes</span>
                  </div>
                  {isSelected && (
                    <span className="text-xs font-medium text-slate-900">
                      Active Focus
                    </span>
                  )}
                </div>

                {/* Primary Title & Suggestion */}
                <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                  {nudge.title}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {nudge.suggestion}
                </p>

                {/* Quick Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectNudge(nudge);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-200/80 text-slate-800 hover:bg-slate-300/80'
                    }`}
                  >
                    Inspect Context
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAskAssistant(nudge);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ask Assistant
                  </button>
                  {!isDismissed && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDismissNudge(nudge.id);
                      }}
                      aria-label={`Dismiss ${nudge.title}`}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>

                {/* Collapsible "Why am I seeing this?" path trace */}
                <div className="mt-3 pt-2.5 border-t border-slate-200/80">
                  <button
                    type="button"
                    aria-expanded={isTraceExpanded}
                    onClick={(e) => toggleTrace(nudge.id, e)}
                    className="flex items-center justify-between w-full text-left text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    <span>Why am I seeing this?</span>
                    {isTraceExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {isTraceExpanded && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-2.5 space-y-2 text-xs"
                    >
                      <p className="font-mono text-[11px] text-slate-700 bg-slate-50 p-2 rounded border border-slate-200 leading-relaxed">
                        {nudge.pathTraceSummary}
                      </p>

                      {/* Interactive Step Chain */}
                      <div className="space-y-1">
                        {nudge.pathTraceSteps.map((step, idx) => (
                          <div
                            key={`${nudge.id}-${step.nodeId}-${idx}`}
                            className="flex items-center flex-wrap gap-1.5 text-[11px]"
                          >
                            <span className="font-mono text-slate-500">
                              {step.nodeLabel}:
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onSelectNodeFromTrace(step.nodeId, nudge.id)
                              }
                              className="font-medium text-slate-900 underline decoration-slate-400 underline-offset-2 hover:decoration-slate-900 cursor-pointer"
                            >
                              {step.nodeTitle}
                            </button>
                            {step.viaRelationship && (
                              <span className="font-mono text-[10px] text-slate-500">
                                —[{step.viaRelationship}]→
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="pt-1">
                        <span className="block text-[10px] text-slate-500 mb-0.5">
                          Cypher Property Graph Pattern:
                        </span>
                        <code className="block font-mono text-[10px] text-slate-600 bg-slate-50 px-2 py-1.5 rounded border border-slate-200 break-words">
                          {nudge.cypherPattern}
                        </code>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};
