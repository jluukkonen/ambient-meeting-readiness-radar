import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  Check,
  ChevronDown,
  FolderSearch,
  LayoutList,
  Loader2,
  Network,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  MessageSquareText,
} from 'lucide-react';
import {
  AmbientSignalInput,
  GraphNode,
  ProactiveNudge,
  ScenarioDefinition,
  ScenarioId,
  checkRelateHealth,
} from '../data/mockGraphService';
import { AmbientSignalDialog } from './AmbientSignalDialog';

interface TopBarProps {
  workspaceMode: 'personal' | 'demo';
  onChangeWorkspaceMode: (mode: 'personal' | 'demo') => void;
  personalView: 'brief' | 'graph';
  onChangePersonalView: (view: 'brief' | 'graph') => void;
  scenarios: ScenarioDefinition[];
  activeScenario: ScenarioDefinition;
  onSelectScenario: (scenarioId: ScenarioId) => void;
  selectedMeetingId: string;
  onSelectMeeting: (meetingId: string) => void;
  nudges: ProactiveNudge[];
  onResetWorkspace: () => void;
  onOpenAskDrawer: () => void;
  graphNodes: GraphNode[];
  isGraphMutating: boolean;
  isScanning: boolean;
  onIngestSignal: (signal: Omit<AmbientSignalInput, 'scenarioId'>) => Promise<void>;
  onResetDemoGraph: () => Promise<void>;
  onScanLocalFolder: (workspacePath?: string) => Promise<void>;
}

type DataSourceState = 'checking' | 'live' | 'offline';

function sortEventsChronologically(events: GraphNode[]): GraphNode[] {
  return [...events].sort((a, b) => {
    const aStart = typeof a.properties.startsAt === 'string' ? a.properties.startsAt : '';
    const bStart = typeof b.properties.startsAt === 'string' ? b.properties.startsAt : '';
    if (aStart && bStart) return aStart.localeCompare(bStart);
    if (aStart) return -1;
    if (bStart) return 1;
    return a.title.localeCompare(b.title);
  });
}

function countRisksForMeeting(nudges: ProactiveNudge[], meetingId: string): number {
  return nudges.filter(
    (nudge) =>
      nudge.meetingId === meetingId || nudge.relatedNodeIds.includes(meetingId)
  ).length;
}

export const TopBar: React.FC<TopBarProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  personalView,
  onChangePersonalView,
  scenarios,
  activeScenario,
  onSelectScenario,
  selectedMeetingId,
  onSelectMeeting,
  nudges,
  onResetWorkspace,
  onOpenAskDrawer,
  graphNodes,
  isGraphMutating,
  isScanning,
  onIngestSignal,
  onResetDemoGraph,
  onScanLocalFolder,
}) => {
  const [dataSource, setDataSource] = useState<DataSourceState>('checking');
  const [showSignalDialog, setShowSignalDialog] = useState(false);
  const [showDemoMenu, setShowDemoMenu] = useState(false);
  const [showScanPopover, setShowScanPopover] = useState(false);
  const [showMoreMeetings, setShowMoreMeetings] = useState(false);
  const [customPath, setCustomPath] = useState('./sample_workspace');

  const demoMenuRef = useRef<HTMLDivElement | null>(null);
  const scanMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMeetingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refreshHealth = async () => {
      const available = await checkRelateHealth();
      if (!cancelled) setDataSource(available ? 'live' : 'offline');
    };
    void refreshHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  // Close popovers on outside click or Escape
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (demoMenuRef.current && !demoMenuRef.current.contains(target)) {
        setShowDemoMenu(false);
      }
      if (scanMenuRef.current && !scanMenuRef.current.contains(target)) {
        setShowScanPopover(false);
      }
      if (moreMeetingsRef.current && !moreMeetingsRef.current.contains(target)) {
        setShowMoreMeetings(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDemoMenu(false);
        setShowScanPopover(false);
        setShowMoreMeetings(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const events = useMemo(
    () =>
      sortEventsChronologically(
        graphNodes.filter((node) => node.label === 'Event')
      ),
    [graphNodes]
  );

  // Show at most 2 inline meeting pills beside "All Upcoming" so the Top Bar stays 1 clean row
  const { visibleEvents, overflowEvents } = useMemo(() => {
    if (events.length <= 2) {
      return { visibleEvents: events, overflowEvents: [] as GraphNode[] };
    }
    const primary = events.slice(0, 2);
    const rest = events.slice(2);
    if (
      selectedMeetingId !== 'all' &&
      rest.some((ev) => ev.id === selectedMeetingId)
    ) {
      const activeOverflow = rest.find((ev) => ev.id === selectedMeetingId)!;
      return {
        visibleEvents: [primary[0], activeOverflow],
        overflowEvents: [primary[1], ...rest.filter((ev) => ev.id !== activeOverflow.id)],
      };
    }
    return { visibleEvents: primary, overflowEvents: rest };
  }, [events, selectedMeetingId]);

  const statusText =
    dataSource === 'checking'
      ? 'Checking DB…'
      : dataSource === 'live'
        ? 'Live Relate DB'
        : 'Offline Fallback';

  const handleCustomScanSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = customPath.trim();
    setShowScanPopover(false);
    await onScanLocalFolder(
      !trimmed || trimmed === './sample_workspace' ? undefined : trimmed
    );
  };

  return (
    <>
      <header className="sticky top-0 z-30 h-auto min-h-14 border-b border-black/[0.075] bg-[#FAF9F6]/90 backdrop-blur-md shrink-0">
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 lg:h-14 lg:flex-nowrap lg:px-5 lg:py-0">
          {/* Left: Brand + Subtle Live Relate DB Status */}
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="#top"
              onClick={(event) => {
                event.preventDefault();
                onResetWorkspace();
              }}
              className="group inline-flex items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-[#141518]"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#141518] text-[#FAF9F6] shadow-xs transition-transform group-hover:scale-[1.03]">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="8.5"
                    stroke="currentColor"
                    strokeOpacity="0.28"
                    strokeWidth="1.4"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="4.5"
                    stroke="currentColor"
                    strokeOpacity="0.55"
                    strokeWidth="1.4"
                  />
                  <circle cx="12" cy="12" r="2" fill="currentColor" />
                  <circle cx="17.5" cy="7.5" r="1.6" fill="#34D399" />
                </svg>
              </span>
              <span className="font-display text-[16px] font-bold tracking-[-0.025em] text-[#141518]">
                Ambient
              </span>
            </a>

            <div
              role="group"
              aria-label="Workspace mode"
              className="inline-flex items-center rounded-full border border-black/[0.08] bg-[#ECEAE4]/85 p-0.5"
            >
              <button
                type="button"
                onClick={() => onChangeWorkspaceMode('personal')}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'personal'
                    ? 'bg-white text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.08)]'
                    : 'text-[#63666E] hover:text-[#141518]'
                }`}
              >
                My Week
              </button>
              <button
                type="button"
                onClick={() => onChangeWorkspaceMode('demo')}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'demo'
                    ? 'bg-white text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.08)]'
                    : 'text-[#63666E] hover:text-[#141518]'
                }`}
              >
                Demo
              </button>
            </div>

            <div
              role="status"
              aria-live="polite"
              title={
                workspaceMode === 'personal'
                  ? 'Private Relate graph database (./data/personal.rl — gitignored)'
                  : 'Embedded Relate graph database (./data/ambient.rl)'
              }
              className={`hidden 2xl:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                dataSource === 'live'
                  ? 'border-emerald-700/15 bg-emerald-50/90 text-emerald-800'
                  : dataSource === 'offline'
                    ? 'border-amber-700/20 bg-amber-50/90 text-amber-800'
                    : 'border-black/10 bg-white/70 text-[#767982]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  dataSource === 'live'
                    ? 'bg-emerald-600 shadow-[0_0_0_2px_rgba(5,150,105,0.18)]'
                    : dataSource === 'offline'
                      ? 'bg-amber-500'
                      : 'bg-stone-400 animate-pulse'
                }`}
                aria-hidden="true"
              />
              <span>{statusText}</span>
            </div>
          </div>

          {/* Center: Personal Brief|Graph toggle OR Demo Meeting Focus Selector */}
          {workspaceMode === 'personal' ? (
            <nav
              aria-label="Personal workspace view"
              className="order-3 flex w-full items-center justify-start lg:order-2 lg:w-auto lg:justify-center"
            >
              <div className="inline-flex items-center gap-0.5 rounded-full border border-black/[0.07] bg-[#ECEAE4]/85 p-0.5 shadow-inner">
                <button
                  type="button"
                  onClick={() => onChangePersonalView('brief')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    personalView === 'brief'
                      ? 'bg-white text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.08)] border border-black/[0.06]'
                      : 'text-[#63666E] hover:text-[#141518]'
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Brief</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangePersonalView('graph')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    personalView === 'graph'
                      ? 'bg-white text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.08)] border border-black/[0.06]'
                      : 'text-[#63666E] hover:text-[#141518]'
                  }`}
                >
                  <Network className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Graph</span>
                  <span className="rounded-full bg-black/[0.05] px-1.5 font-mono text-[10px] text-[#63666E] tabular-nums">
                    {graphNodes.length}
                  </span>
                </button>
              </div>
            </nav>
          ) : (
          <nav
            aria-label="Upcoming meeting focus"
            className="order-3 flex w-full items-center justify-start lg:order-2 lg:w-auto lg:justify-center"
          >
            <div className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-black/[0.07] bg-[#ECEAE4]/85 p-0.5 shadow-inner">
              <button
                type="button"
                onClick={() => onSelectMeeting('all')}
                className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  selectedMeetingId === 'all'
                    ? 'text-[#141518]'
                    : 'text-[#63666E] hover:text-[#141518]'
                }`}
              >
                {selectedMeetingId === 'all' && (
                  <motion.span
                    layoutId="meeting-focus-pill"
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                    className="absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,26,0.08)] border border-black/[0.06]"
                  />
                )}
                <span className="relative z-10">All Upcoming</span>
                <span
                  className={`relative z-10 rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                    selectedMeetingId === 'all'
                      ? 'bg-[#F5F4F0] text-[#141518]'
                      : 'bg-black/[0.05] text-[#63666E]'
                  }`}
                >
                  {nudges.length}
                </span>
              </button>

              {visibleEvents.map((eventNode) => {
                const isSelected = selectedMeetingId === eventNode.id;
                const riskCount = countRisksForMeeting(nudges, eventNode.id);
                return (
                  <button
                    key={eventNode.id}
                    type="button"
                    title={`${eventNode.title} · ${eventNode.subtitle}`}
                    onClick={() => onSelectMeeting(eventNode.id)}
                    className={`relative inline-flex max-w-[155px] items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      isSelected
                        ? 'text-[#141518]'
                        : 'text-[#63666E] hover:text-[#141518]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="meeting-focus-pill"
                        transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                        className="absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,26,0.08)] border border-black/[0.06]"
                      />
                    )}
                    <Calendar
                      className="relative z-10 h-3 w-3 shrink-0 opacity-60"
                      aria-hidden="true"
                    />
                    <span className="relative z-10 truncate">{eventNode.title}</span>
                    {riskCount > 0 && (
                      <span
                        className={`relative z-10 rounded-full px-1.5 font-mono text-[10px] tabular-nums ${
                          isSelected
                            ? 'bg-orange-100 text-[#C2410C] font-semibold'
                            : 'bg-black/[0.06] text-[#63666E]'
                        }`}
                      >
                        {riskCount}
                      </span>
                    )}
                  </button>
                );
              })}

              {overflowEvents.length > 0 && (
                <div ref={moreMeetingsRef} className="relative">
                  <button
                    type="button"
                    aria-expanded={showMoreMeetings}
                    aria-label="More upcoming meetings"
                    onClick={() => setShowMoreMeetings((prev) => !prev)}
                    className="inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#63666E] hover:text-[#141518] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="font-mono text-[11px]">
                      +{overflowEvents.length}
                    </span>
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </button>

                  <AnimatePresence>
                    {showMoreMeetings && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.97 }}
                        transition={{ duration: 0.14 }}
                        className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-black/[0.09] bg-white p-1.5 ambient-popover-shadow z-40"
                      >
                        <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.1em] text-[#767982]">
                          More Meetings ({overflowEvents.length})
                        </div>
                        {overflowEvents.map((ev) => {
                          const riskCount = countRisksForMeeting(nudges, ev.id);
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => {
                                onSelectMeeting(ev.id);
                                setShowMoreMeetings(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F4F0] transition-colors cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium text-[#141518]">
                                  {ev.title}
                                </div>
                                <div className="truncate text-[11px] text-[#767982]">
                                  {ev.subtitle}
                                </div>
                              </div>
                              {riskCount > 0 && (
                                <span className="shrink-0 rounded-full bg-orange-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#C2410C]">
                                  {riskCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </nav>
          )}

          {/* Right: Ask Ambient (⌘K) + (Demo only: Scan Folder + Demo Tools ▾) */}
          <div className="order-2 flex items-center gap-2 shrink-0 lg:order-3">
            {/* Ask Ambient Drawer Trigger */}
            <button
              type="button"
              onClick={onOpenAskDrawer}
              className="inline-flex items-center gap-2 rounded-full border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-medium text-[#141518] shadow-[0_1px_2px_rgba(20,22,26,0.04)] hover:border-black/25 hover:bg-[#FAF9F6] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquareText className="h-3.5 w-3.5 text-[#4B4E57]" aria-hidden="true" />
              <span>Ask Ambient</span>
              <kbd className="hidden sm:inline-flex items-center rounded bg-[#F5F4F0] px-1.5 py-0.5 font-mono text-[10px] text-[#767982] border border-black/[0.06]">
                ⌘K
              </kbd>
            </button>

            {workspaceMode === 'demo' && (
            <>
            {/* Primary Action: Scan Folder (1-click default OR custom folder popover) */}
            <div ref={scanMenuRef} className="relative inline-flex items-center">
              <div className="inline-flex items-center rounded-full bg-[#141518] text-white shadow-[0_1px_2px_rgba(20,22,26,0.16)]">
                <button
                  type="button"
                  onClick={() => {
                    setShowScanPopover(false);
                    const trimmed = customPath.trim();
                    void onScanLocalFolder(
                      trimmed && trimmed !== './sample_workspace' ? trimmed : undefined
                    );
                  }}
                  disabled={isGraphMutating}
                  className="inline-flex items-center gap-1.5 rounded-l-full pl-3.5 pr-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#25272D] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isScanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isScanning ? 'Scanning…' : 'Scan Folder'}</span>
                </button>
                <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />
                <button
                  type="button"
                  aria-label="Choose local folder path"
                  aria-expanded={showScanPopover}
                  disabled={isGraphMutating}
                  onClick={() => {
                    setShowDemoMenu(false);
                    setShowScanPopover((prev) => !prev);
                  }}
                  className="inline-flex items-center justify-center rounded-r-full pl-1.5 pr-2.5 py-1.5 text-white/80 hover:bg-[#25272D] hover:text-white disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <AnimatePresence>
                {showScanPopover && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute right-0 top-full mt-2 w-80 rounded-2xl border border-black/[0.09] bg-white p-4 ambient-popover-shadow z-40"
                  >
                    <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-[#767982]">
                      Local Workspace Ingestion
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#4B4E57]">
                      Scan local <code className="font-mono text-[11px]">.md</code> notes and{' '}
                      <code className="font-mono text-[11px]">.ics</code> calendars into Relate.
                    </p>
                    <form onSubmit={handleCustomScanSubmit} className="mt-3 space-y-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-[#4B4E57]">
                          Folder path
                        </span>
                        <input
                          type="text"
                          value={customPath}
                          onChange={(event) => setCustomPath(event.target.value)}
                          placeholder="./sample_workspace"
                          className="w-full rounded-lg border border-black/12 bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                        />
                      </label>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCustomPath('./sample_workspace')}
                          className="text-[11px] font-medium text-[#767982] hover:text-[#141518] cursor-pointer"
                        >
                          Default sample
                        </button>
                        <button
                          type="submit"
                          disabled={isGraphMutating}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
                        >
                          <FolderSearch className="h-3 w-3" aria-hidden="true" />
                          <span>Scan Path</span>
                        </button>
                      </div>
                    </form>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Demo Tools Popover (Morph-Navbar inspired single shell) */}
            <div ref={demoMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={showDemoMenu}
                aria-haspopup="menu"
                onClick={() => {
                  setShowScanPopover(false);
                  setShowDemoMenu((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  showDemoMenu
                    ? 'border-[#141518]/25 bg-[#ECEAE4] text-[#141518]'
                    : 'border-black/[0.09] bg-white/75 text-[#4B4E57] hover:border-black/20 hover:bg-white hover:text-[#141518]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Demo Tools</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-150 ${
                    showDemoMenu ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <AnimatePresence>
                {showDemoMenu && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-black/[0.09] bg-white p-2.5 ambient-popover-shadow z-40"
                  >
                    <div className="px-2 py-1 text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-[#767982]">
                      Demo Scenario
                    </div>
                    <div className="mt-1 space-y-1">
                      {scenarios.map((scenario) => {
                        const isCurrent = scenario.id === activeScenario.id;
                        return (
                          <button
                            key={scenario.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isCurrent}
                            onClick={() => {
                              onSelectScenario(scenario.id);
                              setShowDemoMenu(false);
                            }}
                            className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              isCurrent
                                ? 'bg-[#F5F4F0] text-[#141518]'
                                : 'text-[#4B4E57] hover:bg-[#FAF9F6] hover:text-[#141518]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold leading-snug">
                                {scenario.shortLabel}
                              </div>
                              <div className="mt-0.5 text-[11px] leading-snug text-[#767982] line-clamp-2">
                                {scenario.description}
                              </div>
                            </div>
                            {isCurrent && (
                              <Check
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#141518]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="my-2 border-t border-black/[0.07]" />

                    <div className="px-2 py-1 text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-[#767982]">
                      Live Graph Controls
                    </div>
                    <div className="mt-1 space-y-1">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isGraphMutating}
                        onClick={() => {
                          setShowDemoMenu(false);
                          setShowSignalDialog(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#141518] hover:bg-[#F5F4F0] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Sparkles
                          className="h-3.5 w-3.5 text-[#C2410C] shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div>Simulate Signal…</div>
                          <div className="text-[11px] font-normal text-[#767982]">
                            Inject live feedback, edit, or blocker
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={isGraphMutating}
                        onClick={() => {
                          setShowDemoMenu(false);
                          void onResetDemoGraph();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#141518] hover:bg-[#F5F4F0] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <RotateCcw
                          className="h-3.5 w-3.5 text-[#4B4E57] shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div>Reset Demo Graph</div>
                          <div className="text-[11px] font-normal text-[#767982]">
                            Restore clean seeded Relate database
                          </div>
                        </div>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            </>
            )}
          </div>
        </div>
      </header>

      <AmbientSignalDialog
        open={showSignalDialog}
        scenarioId={activeScenario.id}
        scenarioName={activeScenario.name}
        nodes={graphNodes}
        busy={isGraphMutating}
        onClose={() => setShowSignalDialog(false)}
        onSubmit={onIngestSignal}
      />
    </>
  );
};
