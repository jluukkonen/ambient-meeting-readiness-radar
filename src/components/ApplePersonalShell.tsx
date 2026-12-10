import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  ArrowUpRight,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  FolderSearch,
  Inbox,
  Layers,
  Lightbulb,
  Link2,
  List,
  Loader2,
  Mail,
  MessageSquare,
  Network,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Unlink,
  UserPlus,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import type {
  AiProviderStatus,
  CommitTriagePayload,
  GraphData,
  GraphNeighborhood,
  GraphNode,
  GraphRelationship,
  PersonalCapturePayload,
  PersonalProjectSummary,
  ProactiveNudge,
  TriageProposal,
} from '../data/mockGraphService';
import {
  KOI_PALETTES,
  type PondFeedState,
  type PondPhase,
  type PondProjectKoi,
  type PondRippleEvent,
} from '../lib/pondPhaseEngine';
import type { ChatTurn } from './AskAmbientPanel';
import { KoiPondCanvas } from './KoiPondCanvas';
import { AmbientOrb } from './AmbientOrb';
import { ContextGraphPanel } from './ContextGraphPanel';

export type PersonalNavView = 'week' | 'inbox' | 'files' | 'graph' | `project:${string}`;

interface ApplePersonalShellProps {
  graph: GraphData;
  nudges: ProactiveNudge[];
  projects: PersonalProjectSummary[];
  aiStatus: AiProviderStatus | null;
  isLoading: boolean;
  isBusy: boolean;
  isTriaging: boolean;
  isQuerying: boolean;
  messages: ChatTurn[];
  selectedNodeId: string;
  selectedNudgeId: string | null;
  neighborhood: GraphNeighborhood | null;
  inspectorOpenInGraph: boolean;
  onInspectorOpenInGraphChange: (open: boolean) => void;
  onSelectGraphNode: (nodeId: string, openInspector?: boolean) => void;
  onClearGraphNudgeFocus: () => void;
  // Pond Phase Engine
  pondPhase: PondPhase;
  pondWhisper: string | null;
  latestRipple: PondRippleEvent | null;
  stillWater: boolean;
  pondSoundEnabled: boolean;
  onToggleStillWater: () => void;
  onTogglePondSound: () => void;
  onTriggerRipple: (
    nx: number,
    ny: number,
    strength?: 'soft' | 'drop' | 'confirm',
    attractKoi?: boolean
  ) => void;
  onSetDropReady: (active: boolean) => void;
  // Right AI Pane controlled via App (for ⌘K)
  aiPaneOpen: boolean;
  onAiPaneOpenChange: (open: boolean) => void;
  // Actions
  onCapture: (payload: PersonalCapturePayload) => Promise<void>;
  onTriage: (
    payload: Pick<PersonalCapturePayload, 'text' | 'file'>
  ) => Promise<TriageProposal | null>;
  onCommitTriage: (payload: CommitTriagePayload) => Promise<boolean>;
  onSendQuestion: (question: string) => Promise<void>;
  onClearChatHistory: () => void;
  onRevealVaultFile: (vaultPath: string) => Promise<void>;
  onOpenVaultFile?: (vaultPath: string) => Promise<void>;
  onMoveItemToProject?: (nodeId: string, targetProjectId: string) => Promise<void>;
  onSyncCalendar: () => Promise<void>;
  onSyncMail: () => Promise<void>;
  onScanFolder: (folderPath: string, projectId?: string) => Promise<void>;
  onCreateProject: (title: string, description?: string) => Promise<void>;
  onAddWatchedPerson: (input: {
    name: string;
    email?: string;
    projectId: string;
  }) => Promise<void>;
  onCreateMeeting: (input: {
    title: string;
    startsAt: string;
    location?: string;
    projectId?: string;
  }) => Promise<void>;
  onUpdateItem: (
    nodeId: string,
    updates: {
      title?: string;
      content?: string;
      status?: string;
      location?: string;
      startsAt?: string;
    }
  ) => Promise<void>;
  onDeleteItem: (nodeId: string) => Promise<void>;
  onLinkItems: (sourceId: string, targetId: string) => Promise<void>;
  onUnlinkItems: (relId: string) => Promise<void>;
  onResolveRisk: (nudge: ProactiveNudge) => Promise<void>;
  onClearPersonal: () => Promise<void>;
  onSwitchToDemo: () => void;
}

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.ics',
  '.eml',
  '.csv',
  '.json',
  '.log',
  '.yaml',
  '.yml',
  '.tex',
  '.bib',
]);

const MAX_VAULT_UPLOAD_BYTES = 20 * 1024 * 1024;
const CREATE_NEW_PROJECT_SENTINEL = '__create_new_project__';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDayKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/** Monday-based week start, as a local day key. */
function startOfWeekKey(date: Date): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dow = local.getDay();
  local.setDate(local.getDate() + (dow === 0 ? -6 : 1 - dow));
  return toDayKey(local);
}

function addDaysToKey(key: string, days: number): string {
  const date = parseDayKey(key);
  date.setDate(date.getDate() + days);
  return toDayKey(date);
}

function eventDayKey(node: GraphNode): string | null {
  const raw = node.properties.startsAt;
  if (typeof raw !== 'string') return null;
  const time = Date.parse(raw);
  if (Number.isNaN(time)) return null;
  return toDayKey(new Date(time));
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

const NODE_DOT: Record<string, string> = {
  Event: 'bg-amber-500',
  Document: 'bg-sky-600',
  Person: 'bg-violet-600',
  Task: 'bg-rose-600',
  Project: 'bg-emerald-600',
};

function isTextReadableFile(file: File): boolean {
  if (file.type.startsWith('text/') || file.type === 'message/rfc822') return true;
  const dot = file.name.lastIndexOf('.');
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(file.name.slice(dot).toLowerCase());
}

function readFileAsBase64(file: File): Promise<string | undefined> {
  if (file.size > MAX_VAULT_UPLOAD_BYTES) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function formatDayHeading(iso?: string): string {
  if (!iso) return 'Scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function defaultTomorrowLocalInput(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function looksLikeAiPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.includes('?')) return true;
  return /^(what|why|how|when|where|who|show|summarize|list|tell|help|plan|prioritize|create|add|watch|link|connect|organize|find|check|mark|resolve)\b/i.test(
    trimmed
  );
}

function looksLikeEmailPaste(text: string): boolean {
  return /^(from|subject|sent|to):/im.test(text) || (text.includes('\n') && text.length > 180);
}

export const ApplePersonalShell: React.FC<ApplePersonalShellProps> = ({
  graph,
  nudges,
  projects,
  aiStatus,
  isLoading,
  isBusy,
  isTriaging,
  isQuerying,
  messages,
  selectedNodeId,
  selectedNudgeId,
  neighborhood,
  inspectorOpenInGraph,
  onInspectorOpenInGraphChange,
  onSelectGraphNode,
  onClearGraphNudgeFocus,
  pondPhase,
  pondWhisper,
  latestRipple,
  stillWater,
  pondSoundEnabled,
  onToggleStillWater,
  onTogglePondSound,
  onTriggerRipple,
  onSetDropReady,
  aiPaneOpen,
  onAiPaneOpenChange,
  onCapture,
  onTriage,
  onCommitTriage,
  onSendQuestion,
  onClearChatHistory,
  onRevealVaultFile,
  onOpenVaultFile,
  onMoveItemToProject,
  onSyncCalendar,
  onSyncMail,
  onScanFolder,
  onCreateProject,
  onAddWatchedPerson,
  onCreateMeeting,
  onUpdateItem,
  onDeleteItem,
  onLinkItems,
  onUnlinkItems,
  onResolveRisk,
  onClearPersonal,
  onSwitchToDemo,
}) => {
  const [navView, setNavView] = useState<PersonalNavView>('week');

  // Week ribbon (This Week): read-only calendar navigation, no writes
  const [weekStartKey, setWeekStartKey] = useState<string>(() => startOfWeekKey(new Date()));
  const [daySelection, setDaySelection] = useState<{ anchor: string; focus: string } | null>(null);
  const [dragAnchorKey, setDragAnchorKey] = useState<string | null>(null);
  const [dayTick, setDayTick] = useState(0);
  const dayRowRef = useRef<HTMLDivElement | null>(null);
  const weekDirectionRef = useRef<number>(0);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [rippleTick, setRippleTick] = useState<{ tick: number; key: string } | null>(null);
  const calendarWrapRef = useRef<HTMLDivElement | null>(null);
  const [inspectingNodeId, setInspectingNodeId] = useState<string | null>(null);
  const [uiHidden, setUiHidden] = useState(false);
  type RailPanel =
    | 'none'
    | 'week'
    | 'inbox'
    | 'files'
    | 'graph'
    | 'projects'
    | 'project'
    | 'settings';
  const [railPanel, setRailPanel] = useState<RailPanel>('none');
  const [chromeIdle, setChromeIdle] = useState(false);
  const [idleFadeEnabled, setIdleFadeEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('ambient:idleFade') !== 'false';
  });
  const [largerInterface, setLargerInterface] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('ambient:largerInterface') === 'true'
  );
  const [inspectorFromChat, setInspectorFromChat] = useState(false);
  const [inspectorReturnPanel, setInspectorReturnPanel] = useState<RailPanel>('week');

  useEffect(() => {
    document.documentElement.style.zoom = largerInterface ? '1.2' : '';
    window.localStorage.setItem('ambient:largerInterface', String(largerInterface));
    return () => {
      document.documentElement.style.zoom = '';
    };
  }, [largerInterface]);

  // One place that opens a view: it also closes chat and the inspector, so only one surface shows.
  const openView = (view: Parameters<typeof setNavView>[0]) => {
    setNavView(view);
    setRailPanel(
      view === 'week' || view === 'inbox' || view === 'files' || view === 'graph'
        ? view
        : 'project'
    );
    setCalendarOpen(false);
    onAiPaneOpenChange(false);
    setInspectingNodeId(null);
  };

  // Settings / Sync popover
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [showFolderScanInput, setShowFolderScanInput] = useState(false);
  const [folderPathInput, setFolderPathInput] = useState('~/Desktop');
  const settingsRef = useRef<HTMLDivElement | null>(null);

  // Inline create project / add watched person / add meeting / project topic hints
  const [showNewProjectInput, setShowNewProjectInput] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectTopics, setNewProjectTopics] = useState('');
  const [editingProjectTopics, setEditingProjectTopics] = useState(false);
  const [projectTopicDraft, setProjectTopicDraft] = useState('');
  const [showAddMeeting, setShowAddMeeting] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingStartsAt, setMeetingStartsAt] = useState(defaultTomorrowLocalInput);
  const [meetingLocation, setMeetingLocation] = useState('');
  const [showAddPerson, setShowAddPerson] = useState(false);
  const [personName, setPersonName] = useState('');
  const [personEmail, setPersonEmail] = useState('');

  // Floating Spotlight / Capture Bar
  const [barInput, setBarInput] = useState('');
  const [attachedFile, setAttachedFile] = useState<
    NonNullable<PersonalCapturePayload['file']> | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const barInputRef = useRef<HTMLInputElement | null>(null);

  // Full-window & Sidebar Project Drag-and-Drop
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [dragHoverProjectId, setDragHoverProjectId] = useState<string | null>(null);
  const windowDragDepthRef = useRef(0);

  // Floating File-It Glass Sheet (Triage Proposal) + Multi-File Drop Queue + Fish Feed State
  const [feedState, setFeedState] = useState<PondFeedState | null>(null);
  const feedClearTimerRef = useRef<number | null>(null);
  const [fileQueue, setFileQueue] = useState<Array<{ file: File; forcedProjectId?: string }>>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  const [queuePosition, setQueuePosition] = useState(0);
  const [isBatchFiling, setIsBatchFiling] = useState(false);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [triageDraftText, setTriageDraftText] = useState<string | undefined>(undefined);
  const [triageProposal, setTriageProposal] = useState<TriageProposal | null>(null);
  const [triageTitle, setTriageTitle] = useState('');
  const [triageFolder, setTriageFolder] = useState('Inbox');
  const [triageProjectChoice, setTriageProjectChoice] = useState('');
  const [triageNewProjectName, setTriageNewProjectName] = useState('');
  const [triageEventId, setTriageEventId] = useState('');
  const [triageSelectedTasks, setTriageSelectedTasks] = useState<Record<number, boolean>>({});

  // Right Inspector Edit State
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');

  // Right AI Chat Pane state
  const [chatInput, setChatInput] = useState('');
  const [expandedCypherTurns, setExpandedCypherTurns] = useState<Set<string>>(
    () => new Set()
  );
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Derived graph helpers
  const nodesById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes]
  );

  const getConnectedNodes = (nodeId: string): GraphNode[] => {
    const neighborIds = new Set<string>();
    for (const rel of graph.relationships) {
      if (rel.source === nodeId) neighborIds.add(rel.target);
      if (rel.target === nodeId) neighborIds.add(rel.source);
    }
    return [...neighborIds]
      .map((id) => nodesById.get(id))
      .filter((n): n is GraphNode => Boolean(n));
  };

  const getIncidentLinks = (
    nodeId: string
  ): Array<{ rel: GraphRelationship; other: GraphNode }> => {
    const list: Array<{ rel: GraphRelationship; other: GraphNode }> = [];
    for (const rel of graph.relationships) {
      const otherId =
        rel.source === nodeId ? rel.target : rel.target === nodeId ? rel.source : null;
      if (!otherId) continue;
      const other = nodesById.get(otherId);
      if (other) list.push({ rel, other });
    }
    return list;
  };

  const events = useMemo(() => {
    return graph.nodes
      .filter((n) => n.label === 'Event')
      .sort((a, b) => {
        const aTime =
          typeof a.properties.startsAt === 'string'
            ? Date.parse(a.properties.startsAt)
            : Number.POSITIVE_INFINITY;
        const bTime =
          typeof b.properties.startsAt === 'string'
            ? Date.parse(b.properties.startsAt)
            : Number.POSITIVE_INFINITY;
        return aTime - bTime;
      });
  }, [graph.nodes]);

  const activeWorkItems = useMemo(() => {
    return graph.nodes
      .filter(
        (n) =>
          (n.label === 'Document' || n.label === 'Task') &&
          n.properties.resolved !== true &&
          n.properties.status !== 'Done'
      )
      .sort((a, b) => {
        const aMod =
          typeof a.properties.modifiedAt === 'string'
            ? Date.parse(a.properties.modifiedAt)
            : 0;
        const bMod =
          typeof b.properties.modifiedAt === 'string'
            ? Date.parse(b.properties.modifiedAt)
            : 0;
        return bMod - aMod;
      });
  }, [graph.nodes]);

  const inboxItems = useMemo(() => {
    return activeWorkItems.filter((item) => {
      const neighbors = getConnectedNodes(item.id);
      return !neighbors.some((n) => n.label === 'Project');
    });
  }, [activeWorkItems, graph.relationships, nodesById]);

  const vaultFileItems = useMemo(() => {
    return activeWorkItems.filter(
      (item) => typeof item.properties.vaultPath === 'string'
    );
  }, [activeWorkItems]);

  const activeProjectId = navView.startsWith('project:')
    ? navView.slice('project:'.length)
    : null;

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  // If active project was deleted, fall back cleanly to This Week
  useEffect(() => {
    if (activeProjectId && !activeProject) {
      openView('week');
    }
  }, [activeProjectId, activeProject]);

  const projectItemCountById = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of projects) {
      const connected = getConnectedNodes(p.id).filter(
        (n) =>
          (n.label === 'Document' || n.label === 'Task' || n.label === 'Event') &&
          n.properties.resolved !== true &&
          n.properties.status !== 'Done'
      );
      counts[p.id] = connected.length;
    }
    return counts;
  }, [projects, graph.relationships, nodesById]);

  const projectKois: PondProjectKoi[] = useMemo(() => {
    return projects.map((proj, idx) => ({
      id: proj.id,
      title: proj.title,
      colorIndex: idx,
      connectedCount: (projectItemCountById[proj.id] ?? 0) + proj.watchedPeople.length,
      hasAttention: nudges.some((n) => n.relatedNodeIds.includes(proj.id)),
    }));
  }, [projects, projectItemCountById, nudges]);

  useEffect(() => {
    setEditingProjectTopics(false);
    setProjectTopicDraft(activeProject?.description ?? '');
  }, [activeProject?.id, activeProject?.description]);

  useEffect(() => {
    return () => {
      if (feedClearTimerRef.current) window.clearTimeout(feedClearTimerRef.current);
    };
  }, []);

  const totalWatchedPeople = useMemo(
    () => projects.reduce((sum, p) => sum + p.watchedPeople.length, 0),
    [projects]
  );

  const activeGraphNudge =
    nudges.find((n) => n.id === selectedNudgeId) ?? null;

  const inspectingNode = inspectingNodeId
    ? nodesById.get(inspectingNodeId) ?? null
    : null;

  const closeInspector = () => {
    setInspectingNodeId(null);
    if (inspectorFromChat) onAiPaneOpenChange(true);
    else setRailPanel(inspectorReturnPanel === 'none' ? 'week' : inspectorReturnPanel);
  };

  const openInspector = (node: GraphNode) => {
    setInspectorFromChat(aiPaneOpen);
    setInspectorReturnPanel(railPanel);
    setCalendarOpen(false);
    onAiPaneOpenChange(false);
    setRailPanel('none');
    setInspectingNodeId(node.id);
    setEditTitle(node.title);
    setEditContent(
      typeof node.properties.content === 'string'
        ? node.properties.content
        : typeof node.properties.description === 'string'
          ? node.properties.description
          : ''
    );
    setLinkTargetId('');
  };

  // Close settings popover on outside click / Escape
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        settingsRef.current &&
        !settingsRef.current.contains(event.target as Node)
      ) {
        setShowSettingsPopover(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowSettingsPopover(false);
      if (triageProposal) clearTriageState();
      if (uiHidden) {
        setUiHidden(false);
        return;
      }
      if (calendarOpen) {
        setCalendarOpen(false);
        return;
      }
      if (inspectingNodeId || aiPaneOpen || railPanel !== 'none') {
        setInspectingNodeId(null);
        onAiPaneOpenChange(false);
        setRailPanel('none');
        return;
      }
      setUiHidden(true);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [triageProposal, uiHidden, calendarOpen, inspectingNodeId, aiPaneOpen, railPanel]);

  // The chrome fades away when the pond is left alone; any activity brings it back.
  useEffect(() => {
    if (!idleFadeEnabled) {
      setChromeIdle(false);
      return;
    }
    let timer: number | null = null;
    const wake = () => {
      setChromeIdle(false);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setChromeIdle(true), 8000);
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin'] as const;
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, wake));
    };
  }, [idleFadeEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('ambient:idleFade', String(idleFadeEnabled));
  }, [idleFadeEnabled]);

  // Smooth scroll AI pane on new messages
  useEffect(() => {
    if (aiPaneOpen && chatScrollRef.current) {
      chatScrollRef.current.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages.length, isQuerying, aiPaneOpen]);

  const clearTriageState = (clearQueue = true, clearFeed = true) => {
    setTriageProposal(null);
    setTriageDraftText(undefined);
    setAttachedFile(null);
    setTriageTitle('');
    setTriageFolder('Inbox');
    setTriageProjectChoice('');
    setTriageNewProjectName('');
    setTriageEventId('');
    setTriageSelectedTasks({});
    if (clearFeed) {
      if (feedClearTimerRef.current) window.clearTimeout(feedClearTimerRef.current);
      setFeedState(null);
    }
    if (clearQueue) {
      setFileQueue([]);
      setQueueTotal(0);
      setQueuePosition(0);
      setIsBatchFiling(false);
      setBatchStatus(null);
    }
  };

  const applyTriageProposal = (
    proposal: TriageProposal,
    forcedProjectId?: string
  ) => {
    setTriageProposal(proposal);
    setTriageTitle(proposal.title);

    const targetProjId = forcedProjectId || proposal.suggestedProjectId || '';
    const targetProj = projects.find((p) => p.id === targetProjId);

    if (targetProj) {
      setTriageProjectChoice(targetProj.id);
      setTriageNewProjectName('');
      const safeFolder = targetProj.title.replace(/[^\w\s-]/g, '').trim();
      setTriageFolder(safeFolder ? `Projects/${safeFolder}` : proposal.suggestedFolder || 'Inbox');
    } else if (proposal.createNewProjectTitle) {
      setTriageProjectChoice(CREATE_NEW_PROJECT_SENTINEL);
      setTriageNewProjectName(proposal.createNewProjectTitle);
      setTriageFolder(proposal.suggestedFolder || 'Inbox');
    } else {
      setTriageProjectChoice('');
      setTriageNewProjectName('');
      setTriageFolder(proposal.suggestedFolder || 'Inbox');
    }

    // Summon the matching project's koi smoothly toward the floating feed pellets!
    setFeedState((prev) =>
      prev
        ? {
            ...prev,
            status: targetProj ? 'claimed' : 'floating',
            targetProjectId: targetProj?.id,
          }
        : prev
    );

    setTriageEventId(proposal.suggestedEventId || '');
    const checks: Record<number, boolean> = {};
    proposal.suggestedTasks.forEach((_, idx) => {
      checks[idx] = true;
    });
    setTriageSelectedTasks(checks);
  };

  const readFilePayload = async (
    file: File
  ): Promise<NonNullable<PersonalCapturePayload['file']>> => {
    const [textContent, base64Content] = await Promise.all([
      isTextReadableFile(file)
        ? file.text().then((t) => t.slice(0, 120_000)).catch(() => undefined)
        : Promise.resolve(undefined),
      readFileAsBase64(file),
    ]);
    return {
      name: file.name,
      mimeType: file.type || undefined,
      size: file.size,
      lastModified: new Date(file.lastModified).toISOString(),
      textContent,
      base64Content,
    };
  };

  const processSingleFileInSheet = async (
    file: File,
    forcedProjectId?: string,
    includeBarText = false
  ) => {
    const filePayload = await readFilePayload(file);
    const noteText = includeBarText ? barInput.trim() || undefined : undefined;
    setAttachedFile(filePayload);
    setTriageDraftText(noteText);
    const proposal = await onTriage({
      text: noteText,
      file: filePayload,
    });
    if (proposal) {
      applyTriageProposal(proposal, forcedProjectId || activeProjectId || undefined);
    }
  };

  const processDroppedOrPickedFiles = async (
    files: File[],
    forcedProjectId?: string,
    dropNx = 0.28,
    dropNy = 0.44
  ) => {
    const batch = files.slice(0, 15);
    if (batch.length === 0) return;
    if (feedClearTimerRef.current) window.clearTimeout(feedClearTimerRef.current);

    // Scatter warm golden fish feed pellets onto the pond where the file landed!
    // If dropped over the center glass sheet, nudge gently into visible open pond water
    const visibleX = dropNx > 0.34 && dropNx < 0.78 ? 0.25 : dropNx;
    const visibleY = Math.max(0.18, Math.min(0.76, dropNy));
    const initialProjectId = forcedProjectId || activeProjectId || undefined;
    setFeedState({
      id: Date.now() + Math.random(),
      x: visibleX,
      y: visibleY,
      status: initialProjectId ? 'claimed' : 'floating',
      targetProjectId: initialProjectId,
      pelletCount: Math.min(5, Math.max(2, batch.length + 1)),
    });
    onTriggerRipple(visibleX, visibleY, 'drop', true);

    const [first, ...rest] = batch;
    setFileQueue(rest.map((f) => ({ file: f, forcedProjectId })));
    setQueueTotal(batch.length);
    setQueuePosition(1);
    setTriageProposal(null);
    await processSingleFileInSheet(first, forcedProjectId, batch.length === 1);
  };

  const advanceFileQueue = async (
    remainingQueue: Array<{ file: File; forcedProjectId?: string }>,
    nextPos: number
  ) => {
    if (remainingQueue.length === 0) {
      clearTriageState(true);
      return;
    }
    const [nextItem, ...rest] = remainingQueue;
    setFileQueue(rest);
    setQueuePosition(nextPos);
    setTriageProposal(null);
    await processSingleFileInSheet(nextItem.file, nextItem.forcedProjectId, false);
  };

  const handlePrepMeeting = (ev: GraphNode) => {
    setInspectingNodeId(null);
    onAiPaneOpenChange(true);
    onTriggerRipple(0.68, 0.35, 'soft', true);
    void onSendQuestion(
      `Prepare a concise pre-meeting brief for "${ev.title}" using all connected files, notes, emails, people, and open tasks in my week. Highlight key points to discuss, open questions, and anything unfinished.`
    );
  };

  // Full-window drag-and-drop so files can be dropped anywhere onto the pond
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const handleWindowDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      windowDragDepthRef.current += 1;
      setIsWindowDragging(true);
      onSetDropReady(true);
    };

    const handleWindowDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const handleWindowDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      windowDragDepthRef.current = Math.max(0, windowDragDepthRef.current - 1);
      if (windowDragDepthRef.current === 0) {
        setIsWindowDragging(false);
        setDragHoverProjectId(null);
        onSetDropReady(false);
      }
    };

    const handleWindowDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      windowDragDepthRef.current = 0;
      setIsWindowDragging(false);
      setDragHoverProjectId(null);
      onSetDropReady(false);
      const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
      if (droppedFiles.length > 0) {
        const nx = (e.clientX || window.innerWidth * 0.5) / (window.innerWidth || 1);
        const ny = (e.clientY || window.innerHeight * 0.5) / (window.innerHeight || 1);
        void processDroppedOrPickedFiles(droppedFiles, undefined, nx, ny);
      }
    };

    window.addEventListener('dragenter', handleWindowDragEnter);
    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('dragleave', handleWindowDragLeave);
    window.addEventListener('drop', handleWindowDrop);
    return () => {
      window.removeEventListener('dragenter', handleWindowDragEnter);
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('dragleave', handleWindowDragLeave);
      window.removeEventListener('drop', handleWindowDrop);
    };
  });

  const handleProjectRowDrop = (
    e: React.DragEvent,
    projectId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    windowDragDepthRef.current = 0;
    setIsWindowDragging(false);
    setDragHoverProjectId(null);
    onSetDropReady(false);

    // 1. Existing Inbox/Week item dragged onto a sidebar project -> feed to that project's koi!
    const draggedNodeId = e.dataTransfer.getData('application/x-ambient-node-id');
    if (draggedNodeId && onMoveItemToProject) {
      if (feedClearTimerRef.current) window.clearTimeout(feedClearTimerRef.current);
      const nx = Math.min(0.32, Math.max(0.2, (e.clientX + 70) / (window.innerWidth || 1)));
      const ny = Math.max(0.2, Math.min(0.75, e.clientY / (window.innerHeight || 1)));
      setFeedState({
        id: Date.now() + Math.random(),
        x: nx,
        y: ny,
        status: 'eating',
        targetProjectId: projectId,
        pelletCount: 3,
      });
      onTriggerRipple(nx, ny, 'drop', true);
      void onMoveItemToProject(draggedNodeId, projectId);
      feedClearTimerRef.current = window.setTimeout(() => setFeedState(null), 1700);
      return;
    }

    // 2. External OS file(s) dropped directly onto a sidebar project
    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) {
      const nx = e.clientX / (window.innerWidth || 1);
      const ny = e.clientY / (window.innerHeight || 1);
      void processDroppedOrPickedFiles(droppedFiles, projectId, nx, ny);
    }
  };

  const handleBarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = barInput.trim();
    if ((!text && !attachedFile) || isBusy || isTriaging || isQuerying) return;

    // If a file is attached or it looks like a pasted email, run Smart Organize
    if (attachedFile || looksLikeEmailPaste(text)) {
      setTriageDraftText(text || undefined);
      const proposal = await onTriage({
        text: text || undefined,
        file: attachedFile ?? undefined,
      });
      if (proposal) {
        applyTriageProposal(proposal, activeProjectId || undefined);
      }
      return;
    }

    // If it reads like a question or AI instruction, open side-by-side AI pane and run agent
    if (looksLikeAiPrompt(text)) {
      setBarInput('');
      setInspectingNodeId(null);
      onAiPaneOpenChange(true);
      await onSendQuestion(text);
      return;
    }

    // Otherwise save smoothly as a quick thought/note/task linked to active project if viewing one
    setBarInput('');
    onTriggerRipple(0.5, 0.84, 'confirm', false);
    await onCapture({
      text,
      projectId: activeProjectId || undefined,
    });
  };

  const handleApproveTriage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!triageProposal || isBusy || isBatchFiling) return;
    const tasksToCreate = triageProposal.suggestedTasks.filter(
      (_, idx) => triageSelectedTasks[idx] !== false
    );
    const isCreatingProject =
      triageProjectChoice === CREATE_NEW_PROJECT_SENTINEL &&
      triageNewProjectName.trim().length > 0;

    const chosenProjectId =
      triageProjectChoice && triageProjectChoice !== CREATE_NEW_PROJECT_SENTINEL
        ? triageProjectChoice
        : undefined;

    // Trigger the winning project's koi to swoop in and eat the floating pellets!
    setFeedState((prev) =>
      prev
        ? {
            ...prev,
            status: 'eating',
            targetProjectId: chosenProjectId ?? prev.targetProjectId,
          }
        : prev
    );

    const ok = await onCommitTriage({
      text: triageDraftText,
      file: attachedFile ?? undefined,
      title: triageTitle.trim() || triageProposal.title,
      kind: triageProposal.kind,
      projectId: chosenProjectId,
      createNewProjectTitle: isCreatingProject ? triageNewProjectName.trim() : undefined,
      eventId: triageEventId || undefined,
      vaultFolder: triageFolder.trim() || 'Inbox',
      tasksToCreate,
    });
    if (ok) {
      setBarInput('');
      if (fileQueue.length > 0) {
        // Scatter fresh pellets for the next file after a beat
        await advanceFileQueue(fileQueue, queuePosition + 1);
      } else {
        clearTriageState(true, false);
        feedClearTimerRef.current = window.setTimeout(() => {
          setFeedState(null);
        }, 1600);
      }
    }
  };

  const handleAutoFileAllRemaining = async () => {
    if (!triageProposal || isBusy || isBatchFiling) return;
    setIsBatchFiling(true);
    try {
      // 1. Commit the currently open file with user's chosen settings
      const currentTasks = triageProposal.suggestedTasks.filter(
        (_, idx) => triageSelectedTasks[idx] !== false
      );
      const isCreatingProject =
        triageProjectChoice === CREATE_NEW_PROJECT_SENTINEL &&
        triageNewProjectName.trim().length > 0;
      const inheritedProjectId =
        triageProjectChoice && triageProjectChoice !== CREATE_NEW_PROJECT_SENTINEL
          ? triageProjectChoice
          : undefined;
      const inheritedEventId = triageEventId || undefined;

      setBatchStatus(`Filing ${queuePosition} of ${queueTotal}: ${attachedFile?.name ?? triageTitle}…`);
      await onCommitTriage({
        text: triageDraftText,
        file: attachedFile ?? undefined,
        title: triageTitle.trim() || triageProposal.title,
        kind: triageProposal.kind,
        projectId: inheritedProjectId,
        createNewProjectTitle: isCreatingProject ? triageNewProjectName.trim() : undefined,
        eventId: inheritedEventId,
        vaultFolder: triageFolder.trim() || 'Inbox',
        tasksToCreate: currentTasks,
      });

      // 2. Automatically triage & file every remaining file in the queue
      const remaining = [...fileQueue];
      for (let i = 0; i < remaining.length; i++) {
        const entry = remaining[i];
        const pos = queuePosition + 1 + i;
        setQueuePosition(pos);
        setBatchStatus(`Reading & filing ${pos} of ${queueTotal}: ${entry.file.name}…`);
        const filePayload = await readFilePayload(entry.file);
        const proposal = await onTriage({ file: filePayload });
        const targetProjId = entry.forcedProjectId || proposal?.suggestedProjectId || inheritedProjectId;
        const targetProj = projects.find((p) => p.id === targetProjId);
        const fallbackFolder = targetProj
          ? `Projects/${targetProj.title.replace(/[^\w\s-]/g, '').trim()}`
          : 'Inbox';
        setFeedState((prev) =>
          prev
            ? {
                ...prev,
                status: 'eating',
                targetProjectId: targetProjId ?? prev.targetProjectId,
              }
            : prev
        );
        await onCommitTriage({
          file: filePayload,
          title: proposal?.title || entry.file.name,
          kind: proposal?.kind || 'file',
          projectId: targetProjId,
          createNewProjectTitle: !targetProjId ? proposal?.createNewProjectTitle : undefined,
          eventId: proposal?.suggestedEventId || inheritedEventId,
          vaultFolder: proposal?.suggestedFolder || fallbackFolder,
          tasksToCreate: proposal?.suggestedTasks.slice(0, 2) ?? [],
        });
      }
      setBarInput('');
      clearTriageState(true, false);
      feedClearTimerRef.current = window.setTimeout(() => setFeedState(null), 1600);
    } finally {
      setIsBatchFiling(false);
      setBatchStatus(null);
    }
  };

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectTitle.trim() || isBusy) return;
    const title = newProjectTitle.trim();
    const desc = newProjectTopics.trim();
    setNewProjectTitle('');
    setNewProjectTopics('');
    setShowNewProjectInput(false);
    await onCreateProject(title, desc || undefined);
  };

  const handleCreateMeetingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTitle.trim() || !meetingStartsAt || isBusy) return;
    await onCreateMeeting({
      title: meetingTitle.trim(),
      startsAt: meetingStartsAt,
      location: meetingLocation.trim() || undefined,
      projectId: activeProjectId || undefined,
    });
    setMeetingTitle('');
    setMeetingLocation('');
    setShowAddMeeting(false);
  };

  const handleAddPersonSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || (!personName.trim() && !personEmail.trim()) || isBusy) return;
    await onAddWatchedPerson({
      name: personName.trim(),
      email: personEmail.trim() || undefined,
      projectId: activeProject.id,
    });
    setPersonName('');
    setPersonEmail('');
    setShowAddPerson(false);
  };

  const handleSaveInspectorEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingNode || isBusy) return;
    await onUpdateItem(inspectingNode.id, {
      title: editTitle.trim() || inspectingNode.title,
      content: editContent,
    });
  };

  const handleRightChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = chatInput.trim();
    if (!q || isQuerying) return;
    setChatInput('');
    await onSendQuestion(q);
  };

  const toggleCypher = (turnId: string) => {
    setExpandedCypherTurns((prev) => {
      const next = new Set(prev);
      if (next.has(turnId)) next.delete(turnId);
      else next.add(turnId);
      return next;
    });
  };

  const renderFormattedText = (rawText: string, isUser: boolean) => {
    return rawText.split('\n').map((line, lineIdx) => {
      const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
      return (
        <p key={lineIdx} className={lineIdx > 0 ? 'mt-1.5' : ''}>
          {tokens.map((token, idx) => {
            if (token.startsWith('**') && token.endsWith('**')) {
              return (
                <strong
                  key={idx}
                  className={isUser ? 'font-semibold text-white' : 'font-semibold text-[#15201D]'}
                >
                  {token.slice(2, -2)}
                </strong>
              );
            }
            if (token.startsWith('`') && token.endsWith('`')) {
              return (
                <code
                  key={idx}
                  className={
                    isUser
                      ? 'rounded bg-white/20 px-1 py-0.5 font-mono text-[11px] text-white'
                      : 'rounded bg-[#EEF3F0] px-1 py-0.5 font-mono text-[11px] text-[#15201D]'
                  }
                >
                  {token.slice(1, -1)}
                </code>
              );
            }
            return <React.Fragment key={idx}>{token}</React.Fragment>;
          })}
        </p>
      );
    });
  };

  const todayFormatted = useMemo(() => {
    void dayTick;
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }, [dayTick]);

  // Filtered items when viewing a specific project
  const projectConnectedNodes = useMemo(() => {
    if (!activeProject) return { meetings: [] as GraphNode[], items: [] as GraphNode[] };
    const connected = getConnectedNodes(activeProject.id);
    const meetings = connected
      .filter((n) => n.label === 'Event')
      .sort((a, b) =>
        String(a.properties.startsAt ?? '').localeCompare(String(b.properties.startsAt ?? ''))
      );
    const items = connected.filter(
      (n) =>
        (n.label === 'Document' || n.label === 'Task') &&
        n.properties.resolved !== true &&
        n.properties.status !== 'Done'
    );
    return { meetings, items };
  }, [activeProject, graph.relationships, nodesById]);

  const rightPaneMode: 'closed' | 'ai' | 'inspector' = aiPaneOpen
    ? 'ai'
    : inspectingNode
      ? 'inspector'
      : 'closed';

  const starterChips = [
    'What should I prioritize before my next meeting?',
    'Create a project for my Monday presentation and add a task to finish slides',
    'Summarize everything connected to my watched project people',
  ];

  // ---------- Week ribbon: read-only calendar navigation ----------
  const prefersReducedMotion = usePrefersReducedMotion();
  const calmMotion = stillWater || prefersReducedMotion;

  const todayKey = useMemo(() => {
    void dayTick;
    return toDayKey(new Date());
  }, [dayTick]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setDayTick((tick) => (toDayKey(new Date()) === todayKey ? tick : tick + 1));
    }, 60000);
    return () => window.clearInterval(id);
  }, [todayKey]);

  const weekDays = useMemo(() => {
    const start = parseDayKey(weekStartKey);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return { key: toDayKey(date), date };
    });
  }, [weekStartKey]);

  const eventsByDayKey = useMemo(() => {
    const map = new Map<string, GraphNode[]>();
    for (const ev of events) {
      const key = eventDayKey(ev);
      if (!key) continue;
      const bucket = map.get(key);
      if (bucket) bucket.push(ev);
      else map.set(key, [ev]);
    }
    return map;
  }, [events]);

  const undatedEvents = useMemo(
    () => events.filter((ev) => eventDayKey(ev) === null),
    [events]
  );

  const selectedRange = useMemo(() => {
    if (!daySelection) return null;
    return daySelection.anchor <= daySelection.focus
      ? { start: daySelection.anchor, end: daySelection.focus }
      : { start: daySelection.focus, end: daySelection.anchor };
  }, [daySelection]);

  const bandRange = useMemo(() => {
    if (!selectedRange) return null;
    const startIdx = weekDays.findIndex((day) => day.key === selectedRange.start);
    const endIdx = weekDays.findIndex((day) => day.key === selectedRange.end);
    if (startIdx < 0 || endIdx < 0) return null;
    return { startIdx, endIdx };
  }, [selectedRange, weekDays]);

  const selectedEvents = useMemo(() => {
    const start = selectedRange ? selectedRange.start : weekStartKey;
    const end = selectedRange ? selectedRange.end : addDaysToKey(weekStartKey, 6);
    return events.filter((ev) => {
      const key = eventDayKey(ev);
      return key !== null && key >= start && key <= end;
    });
  }, [events, selectedRange, weekStartKey]);

  const weekMeetingCount = useMemo(
    () => weekDays.reduce((sum, day) => sum + (eventsByDayKey.get(day.key)?.length ?? 0), 0),
    [weekDays, eventsByDayKey]
  );

  const rangeSummary = useMemo(() => {
    const formatDay = (key: string, withMonth: boolean) => {
      const date = parseDayKey(key);
      return withMonth
        ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : date.toLocaleDateString('en-US', { day: 'numeric' });
    };
    if (!selectedRange) {
      const weekEnd = addDaysToKey(weekStartKey, 6);
      const sameMonth = parseDayKey(weekStartKey).getMonth() === parseDayKey(weekEnd).getMonth();
      return `This week · ${formatDay(weekStartKey, true)} – ${formatDay(weekEnd, !sameMonth)}`;
    }
    if (selectedRange.start === selectedRange.end) {
      return parseDayKey(selectedRange.start).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
    }
    const sameMonth =
      parseDayKey(selectedRange.start).getMonth() === parseDayKey(selectedRange.end).getMonth();
    return `${formatDay(selectedRange.start, true)} – ${formatDay(selectedRange.end, !sameMonth)}`;
  }, [selectedRange, weekStartKey]);

  const weekRangeLabel = useMemo(() => {
    const start = parseDayKey(weekStartKey);
    const end = parseDayKey(addDaysToKey(weekStartKey, 6));
    const sameMonth = start.getMonth() === end.getMonth();
    const format = (date: Date, withMonth: boolean) =>
      withMonth
        ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : date.toLocaleDateString('en-US', { day: 'numeric' });
    return `${format(start, true)} – ${format(end, !sameMonth)}`;
  }, [weekStartKey]);

  const detailHeading = selectedRange
    ? `${rangeSummary} · ${selectedEvents.length} meeting${selectedEvents.length === 1 ? '' : 's'}`
    : `Upcoming Meetings · ${selectedEvents.length}`;

  const rippleAtClientPoint = (
    clientX: number,
    clientY: number,
    strength: 'soft' | 'drop' | 'confirm' = 'soft'
  ) => {
    if (typeof window === 'undefined') return;
    const nx = Math.min(0.96, Math.max(0.04, clientX / window.innerWidth));
    const ny = Math.min(0.96, Math.max(0.04, clientY / window.innerHeight));
    onTriggerRipple(nx, ny, strength, false);
  };

  const stepWeek = (delta: number) => {
    weekDirectionRef.current = delta;
    setDaySelection(null);
    setWeekStartKey((key) => addDaysToKey(key, delta * 7));
  };

  const jumpToToday = () => {
    weekDirectionRef.current = 0;
    setDaySelection(null);
    setWeekStartKey(startOfWeekKey(new Date()));
  };

  const beginDaySelection = (key: string) => {
    setDaySelection((prev) => {
      if (prev && prev.anchor === prev.focus) {
        if (prev.anchor === key) return null;
        return { anchor: prev.anchor, focus: key };
      }
      return { anchor: key, focus: key };
    });
    setDragAnchorKey(key);
  };

  const handleDayRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragAnchorKey) return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-day-key]');
    const key = cell?.getAttribute('data-day-key');
    if (!key || key === dragAnchorKey) return;
    setDaySelection((prev) =>
      prev && prev.focus === key ? prev : { anchor: dragAnchorKey, focus: key }
    );
  };

  useEffect(() => {
    if (!dragAnchorKey) return;
    const endDrag = () => setDragAnchorKey(null);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, [dragAnchorKey]);

  const anchorIdx = useMemo(() => {
    if (!daySelection) return -1;
    return weekDays.findIndex((day) => day.key === daySelection.anchor);
  }, [daySelection, weekDays]);

  const selectDay = (key: string, clientX: number, clientY: number) => {
    beginDaySelection(key);
    setRippleTick((prev) => ({ tick: (prev?.tick ?? 0) + 1, key }));
    rippleAtClientPoint(clientX, clientY, 'soft');
  };

  const toggleCalendar = () => {
    if (calendarOpen) {
      setCalendarOpen(false);
      return;
    }
    setCalendarOpen(true);
    const rect = calendarWrapRef.current?.getBoundingClientRect();
    if (rect) {
      rippleAtClientPoint(rect.left + Math.min(rect.width, 460) / 2, rect.bottom + 80, 'drop');
    }
  };

  // Dismiss on outside click or Escape while the panel is open.
  useEffect(() => {
    if (!calendarOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const wrap = calendarWrapRef.current;
      if (!wrap) return;
      // The target can be replaced mid-dispatch (a day chip blooms on select), so test the
      // dispatch path as well as the live target before treating a click as outside.
      if (typeof event.composedPath === 'function' && event.composedPath().includes(wrap)) {
        return;
      }
      if (event.target instanceof Node && wrap.contains(event.target)) return;
      setCalendarOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCalendarOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [calendarOpen]);

  // Opening lands focus on the selected day, or today.
  useEffect(() => {
    if (!calendarOpen) return;
    const key = selectedRange ? selectedRange.start : todayKey;
    const id = window.requestAnimationFrame(() => focusDay(key));
    return () => window.cancelAnimationFrame(id);
  }, [calendarOpen]);

  const focusDay = (key: string) => {
    const el = dayRowRef.current?.querySelector<HTMLButtonElement>(`[data-day-key="${key}"]`);
    el?.focus();
  };

  const handleDayKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    key: string,
    index: number
  ) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next = index + (e.key === 'ArrowRight' ? 1 : -1);
      if (next < 0 || next > 6) {
        stepWeek(e.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      focusDay(weekDays[next].key);
      return;
    }
    if (e.key === 'Escape') {
      setCalendarOpen(false);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      selectDay(key, rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
  };

  const renderMeetingCard = (ev: GraphNode) => {
                            const startsAt =
                              typeof ev.properties.startsAt === 'string'
                                ? ev.properties.startsAt
                                : undefined;
                            const connected = getConnectedNodes(ev.id);
                            const attendees = connected.filter((n) => n.label === 'Person');
                            const linkedWork = connected.filter(
                              (n) =>
                                (n.label === 'Document' || n.label === 'Task' || n.label === 'Project') &&
                                n.properties.resolved !== true &&
                                n.properties.status !== 'Done'
                            );

                            return (
                              <div
                                key={ev.id}
                                className="group rounded-2xl border border-[#15201D]/[0.07] bg-white/65 px-4 py-3.5 transition-colors hover:bg-white/85"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div
                                    className="min-w-0 cursor-pointer"
                                    onClick={() => openInspector(ev)}
                                  >
                                    <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#1F6E5C]">
                                      <span>{formatDayHeading(startsAt)}</span>
                                      {startsAt && (
                                        <>
                                          <span className="opacity-40">·</span>
                                          <span className="tabular-nums">{formatTimeShort(startsAt)}</span>
                                        </>
                                      )}
                                      {typeof ev.properties.location === 'string' &&
                                        ev.properties.location.trim() && (
                                          <>
                                            <span className="opacity-40">·</span>
                                            <span className="truncate max-w-[200px] text-[#647871]">
                                              {ev.properties.location}
                                            </span>
                                          </>
                                        )}
                                    </div>
                                    <div className="mt-0.5 text-[15px] font-semibold text-[#15201D]">
                                      {ev.title}
                                    </div>
                                    {attendees.length > 0 && (
                                      <div className="mt-0.5 text-[12px] text-[#647871]">
                                        With {attendees.map((p) => p.title).join(', ')}
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={isQuerying}
                                      onClick={() => handlePrepMeeting(ev)}
                                      title={`Prep brief for ${ev.title} with local AI`}
                                      className="inline-flex items-center gap-1 rounded-full border border-[#1F6E5C]/20 bg-[#1F6E5C]/[0.07] px-2.5 py-1 text-[11.5px] font-medium text-[#165446] hover:bg-[#1F6E5C]/15 transition-colors cursor-pointer"
                                    >
                                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                                      <span>Prep</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSelectGraphNode(ev.id, false);
                                        openView('graph');
                                      }}
                                      title="View in Pond Graph"
                                      className="rounded-lg p-1.5 text-[#5C726B] opacity-0 group-hover:opacity-100 hover:bg-[#15201D]/[0.06] transition-opacity cursor-pointer"
                                    >
                                      <Network className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void onDeleteItem(ev.id)}
                                      title="Delete meeting"
                                      className="rounded-lg p-1.5 text-[#7A8C86] opacity-0 group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-700 transition-opacity cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {linkedWork.length > 0 && (
                                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#15201D]/[0.06] pt-2.5">
                                    {linkedWork.map((item) => (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => openInspector(item)}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-[#15201D]/[0.05] px-2.5 py-1 text-[11.5px] font-medium text-[#2A3B36] hover:bg-[#1F6E5C]/12 hover:text-[#123F35] transition-colors cursor-pointer"
                                      >
                                        <span
                                          className={`h-1.5 w-1.5 rounded-full ${NODE_DOT[item.label] ?? 'bg-stone-400'}`}
                                        />
                                        <span className="truncate max-w-[200px]">{item.title}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          };

  const renderItemRow = (item: GraphNode) => {
    const kind = String(item.properties.kind ?? (item.label === 'Task' ? 'task' : 'note'));
    const vaultPath =
      typeof item.properties.vaultPath === 'string' ? item.properties.vaultPath : null;
    const vaultRel =
      typeof item.properties.vaultRelativePath === 'string'
        ? item.properties.vaultRelativePath
        : item.title;
    const neighbors = getConnectedNodes(item.id).filter(
      (n) => n.label === 'Project' || n.label === 'Event' || n.label === 'Person'
    );
    const isSelected = inspectingNodeId === item.id;
    const Icon =
      kind === 'email'
        ? Mail
        : kind === 'idea'
          ? Lightbulb
          : kind === 'task'
            ? CheckCircle2
            : FileText;

    return (
      <div
        key={item.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-ambient-node-id', item.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDragHoverProjectId(null)}
        onClick={() => openInspector(item)}
        title="Click to inspect · Drag onto a sidebar project to feed to its koi"
        className={`group flex items-start justify-between gap-3 rounded-2xl px-3.5 py-3 transition-all cursor-pointer ${
          isSelected
            ? 'bg-[#1F6E5C]/[0.09] ring-1 ring-[#1F6E5C]/25'
            : 'hover:bg-[#15201D]/[0.035]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onTriggerRipple(0.45, 0.45, 'confirm', false);
              void onUpdateItem(item.id, { status: 'Done' });
            }}
            title="Mark done"
            aria-label={`Mark ${item.title} done`}
            className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[#15201D]/25 text-transparent hover:border-[#1F6E5C] hover:bg-[#1F6E5C]/10 hover:text-[#1F6E5C] transition-colors cursor-pointer"
          >
            <Check className="h-2.5 w-2.5" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Icon className="h-3.5 w-3.5 shrink-0 text-[#5C726B]" aria-hidden="true" />
              <span className="truncate text-[13.5px] font-medium text-[#15201D] leading-snug">
                {item.title}
              </span>
            </div>

            {typeof item.properties.content === 'string' &&
              item.properties.content.trim() !== item.title.trim() && (
                <p className="mt-0.5 line-clamp-1 text-[12px] text-[#5B6E68]">
                  {item.properties.content}
                </p>
              )}

            {(vaultPath || neighbors.length > 0) && (
              <div
                className="mt-1.5 flex flex-wrap items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                {vaultPath && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void (onOpenVaultFile
                          ? onOpenVaultFile(vaultPath)
                          : onRevealVaultFile(vaultPath))
                      }
                      title={`Open file: ${vaultPath}`}
                      className="inline-flex max-w-[240px] items-center gap-1 rounded-full bg-[#1F6E5C]/[0.1] px-2 py-0.5 text-[11px] font-medium text-[#165446] hover:bg-[#1F6E5C]/[0.18] transition-colors cursor-pointer"
                    >
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{vaultRel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRevealVaultFile(vaultPath)}
                      title="Reveal in Finder"
                      aria-label={`Reveal ${vaultRel} in Finder`}
                      className="inline-flex items-center gap-0.5 rounded-full bg-[#15201D]/[0.05] px-1.5 py-0.5 text-[10.5px] text-[#5B6E68] hover:bg-[#15201D]/[0.1] hover:text-[#15201D] transition-colors cursor-pointer"
                    >
                      <FolderOpen className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                    </button>
                  </>
                )}
                {neighbors.slice(0, 3).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (n.label === 'Project') {
                        openView(`project:${n.id}`);
                      } else {
                        onSelectGraphNode(n.id, false);
                        openView('graph');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[#15201D]/[0.05] px-2 py-0.5 text-[11px] text-[#4A5E58] hover:bg-[#15201D]/[0.1] transition-colors cursor-pointer"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${NODE_DOT[n.label] ?? 'bg-stone-400'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate max-w-[140px]">{n.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div
          className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onSelectGraphNode(item.id, false);
              openView('graph');
            }}
            title="View in Pond Graph"
            className="rounded-lg p-1.5 text-[#5C726B] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] cursor-pointer"
          >
            <Network className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onDeleteItem(item.id)}
            title="Remove"
            className="rounded-lg p-1.5 text-[#7A8C86] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  const chromeIdleDim =
    chromeIdle &&
    idleFadeEnabled &&
    railPanel === 'none' &&
    !calendarOpen &&
    !aiPaneOpen &&
    !inspectingNodeId &&
    !triageProposal &&
    !isTriaging &&
    !isBatchFiling &&
    !isWindowDragging;

  // Esc hides everything. The idle fade keeps the orb faintly alive so the pond never reads as blank.
  const chromeInteractive = uiHidden ? 'pointer-events-none' : 'pointer-events-auto';
  const railFade = uiHidden || chromeIdleDim ? 'opacity-0' : 'opacity-100';
  const orbFade = uiHidden ? 'opacity-0' : chromeIdleDim ? 'opacity-20' : 'opacity-100';

  const pillDateLabel = useMemo(() => {
    void dayTick;
    return new Date().toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
  }, [dayTick]);

  const todayHasMeetings = useMemo(
    () => (eventsByDayKey.get(todayKey)?.length ?? 0) > 0,
    [eventsByDayKey, todayKey]
  );

  // The pill reads today until a day or span is chosen, then it carries that selection.
  const pillLabel = useMemo(() => {
    if (!selectedRange) return pillDateLabel;
    if (selectedRange.start === selectedRange.end) {
      return parseDayKey(selectedRange.start).toLocaleDateString('en-US', {
        weekday: 'short',
        day: 'numeric',
      });
    }
    const start = parseDayKey(selectedRange.start);
    const end = parseDayKey(selectedRange.end);
    const sameMonth = start.getMonth() === end.getMonth();
    const startPart = start.toLocaleDateString(
      'en-US',
      sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' }
    );
    const endPart = end.toLocaleDateString(
      'en-US',
      sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' }
    );
    return startPart + ' – ' + endPart;
  }, [selectedRange, pillDateLabel]);

  const pillHasMeetings = useMemo(() => {
    if (!selectedRange) return todayHasMeetings;
    const end = parseDayKey(selectedRange.end);
    for (
      let cursor = parseDayKey(selectedRange.start);
      cursor <= end;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
    ) {
      if ((eventsByDayKey.get(toDayKey(cursor))?.length ?? 0) > 0) return true;
    }
    return false;
  }, [selectedRange, todayHasMeetings, eventsByDayKey]);

  return (
    <div
      id="top"
      className="relative flex h-screen w-screen overflow-hidden font-apple text-[#15201D]"
    >
      {/* 1. Full-Bleed Living Painterly Koi Pond Canvas (1 Project = 1 Signature Koi + Floating Fish Feed) */}
      <KoiPondCanvas
        phase={pondPhase}
        stillWater={stillWater}
        latestRipple={latestRipple}
        projectKois={projectKois}
        feedState={feedState}
        immersiveGraph={railPanel === 'graph' || uiHidden}
        onSelectProjectKoi={(projId) => {
          setUiHidden(false);
          openView(`project:${projId}`);
        }}
      />

      {/* 2. Translucent Drop Halo Overlay (shows only when dragging a file over open space, NOT over a sidebar project) */}
      <AnimatePresence>
        {isWindowDragging && !dragHoverProjectId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#18443C]/18 backdrop-blur-[2px]"
          >
            <div className="apple-glass-popover flex flex-col items-center gap-3 rounded-[28px] px-9 py-7 text-center">
              <AmbientOrb phase="drop_ready" size="lg" ollamaActive={aiStatus?.ollamaReachable} />
              <div className="font-editorial text-[26px] leading-tight text-[#15201D]">
                Release into the <em>pond</em>
              </div>
              <p className="max-w-xs text-[13px] leading-relaxed text-[#4C5D57]">
                Ambient will analyze your file, suggest the right folder, and link it to your week — or drop directly onto a project in the sidebar.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Chrome layer: three small anchors over open water. Nothing else is permanent. */}
      <div
        className="relative z-10 h-full w-full min-h-0 pointer-events-none"
      >
        {/* 3A. Slim icon rail: the only permanent chrome on the left edge */}
        <nav
          aria-label="Workspace"
          data-no-ripple
          className={'apple-glass-rail ' + chromeInteractive + ' transition-opacity duration-300 ' + railFade + ' absolute left-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-1 rounded-full px-1.5 py-2 sm:left-4'}
        >
          {(
            [
              { id: 'week', label: 'This Week', icon: List },
              { id: 'inbox', label: 'Inbox', icon: Inbox },
              { id: 'files', label: 'Files', icon: FolderOpen },
              { id: 'graph', label: 'Pond Graph', icon: Network },
              { id: 'projects', label: 'Projects', icon: Layers },
              { id: 'settings', label: 'Sync & Pond', icon: Settings2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active =
              railPanel === item.id || (item.id === 'projects' && railPanel === 'project');
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-pressed={active}
                onClick={() => {
                  if (active) {
                    setRailPanel('none');
                    return;
                  }
                  if (item.id === 'projects' || item.id === 'settings') {
                    setRailPanel(item.id);
                    setCalendarOpen(false);
                    onAiPaneOpenChange(false);
                    setInspectingNodeId(null);
                    return;
                  }
                  openView(item.id as Parameters<typeof setNavView>[0]);
                }}
                className={'flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer ' + (active ? 'bg-[#1F6E5C]/14 text-[#123F35] shadow-[inset_0_0_0_1px_rgba(31,110,92,0.18)]' : 'text-[#4C5D57] hover:bg-[#15201D]/[0.05] hover:text-[#15201D]')}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </nav>

        {/* 3A-2. Calendar pill: the trigger that drops the week calendar */}
    {/* Week calendar: a compact trigger that drops the calendar panel */}
    <div ref={calendarWrapRef} data-no-ripple className={chromeInteractive + ' transition-opacity duration-300 ' + railFade + ' absolute left-0 right-0 top-16 z-30 mx-auto flex w-full max-w-[492px] justify-center px-4'}>
          <button
            type="button"
            onClick={toggleCalendar}
            aria-expanded={calendarOpen}
            aria-controls="ambient-week-panel"
            className="apple-glass-bar inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-medium text-[#15201D] transition-colors hover:bg-white cursor-pointer"
          >
            <Calendar className="h-4 w-4 shrink-0 text-[#1F6E5C]" aria-hidden="true" />
            <span className="tabular-nums">{pillLabel}</span>
            {pillHasMeetings && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#1F6E5C]" aria-hidden="true" />
            )}
            <motion.span
              aria-hidden="true"
              animate={{ rotate: calendarOpen ? 180 : 0 }}
              transition={{ duration: calmMotion ? 0 : 0.2 }}
              className="flex h-5 w-5 items-center justify-center rounded-full text-[#5B6E68]"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </motion.span>
          </button>

          {selectedRange && (
            <button
              type="button"
              onClick={() => setDaySelection(null)}
              aria-label="Clear selected days"
              title="Clear selected days"
              className="apple-glass-bar ml-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[#5B6E68] transition-colors hover:bg-white hover:text-[#15201D] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

      <AnimatePresence>
        {calendarOpen && (
          <motion.div
            id="ambient-week-panel"
            role="group"
            aria-label="Week calendar"
            initial={calmMotion ? { opacity: 0 } : { opacity: 0, scaleY: 0.72, y: -6 }}
            animate={{ opacity: 1, scaleY: 1, y: 0 }}
            exit={{
              opacity: 0,
              scaleY: calmMotion ? 1 : 0.86,
              y: calmMotion ? 0 : -4,
              transition: calmMotion
                ? { duration: 0.15 }
                : { duration: 0.2, ease: 'easeIn' },
            }}
            transition={
              calmMotion
                ? { duration: 0.15 }
                : { type: 'spring', stiffness: 300, damping: 26 }
            }
            style={{ transformOrigin: 'top center' }}
            className="apple-glass-popover absolute left-4 right-4 top-full z-30 mt-2 rounded-[20px]"
          >
            <div className="px-4 pt-3.5 pb-4">
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="truncate text-[12px] font-semibold text-[#15201D]">
                  {weekRangeLabel}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepWeek(-1)}
                    aria-label="Previous week"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#5B6E68] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToToday}
                    className="rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#2A3B36] hover:bg-[#15201D]/[0.06] transition-colors cursor-pointer"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => stepWeek(1)}
                    aria-label="Next week"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#5B6E68] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] transition-colors cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 text-center text-[10.5px] font-medium tracking-wide text-[#6E807A]">
                {WEEKDAY_LABELS.map((label, index) => (
                  <div key={index}>{label}</div>
                ))}
              </div>

              <motion.div
                key={weekStartKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2 }}
                className="mt-1"
              >
                <div
                  ref={dayRowRef}
                  onPointerMove={handleDayRowPointerMove}
                  className={`relative grid grid-cols-7 ${
                    dragAnchorKey ? 'touch-none' : 'touch-pan-y'
                  }`}
                >
                  {bandRange && (
                    <motion.span
                      key={`${daySelection?.anchor ?? 'none'}-${bandRange.startIdx}-${bandRange.endIdx}`}
                      aria-hidden="true"
                      className="apple-glass-ribbon-band pointer-events-none absolute top-0 bottom-0 rounded-[12px]"
                      initial={
                        calmMotion || anchorIdx < 0
                          ? false
                          : {
                              left: `${(anchorIdx / 7) * 100}%`,
                              width: `${(1 / 7) * 100}%`,
                            }
                      }
                      animate={{
                        left: `${(bandRange.startIdx / 7) * 100}%`,
                        width: `${((bandRange.endIdx - bandRange.startIdx + 1) / 7) * 100}%`,
                      }}
                      transition={
                        calmMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 380, damping: 32 }
                      }
                    />
                  )}

                  {weekDays.map((day, index) => {
                    const dayEvents = eventsByDayKey.get(day.key) ?? [];
                    const isEndpoint =
                      selectedRange !== null &&
                      (day.key === selectedRange.start || day.key === selectedRange.end);
                    const inBand =
                      selectedRange !== null &&
                      day.key >= selectedRange.start &&
                      day.key <= selectedRange.end;
                    const isToday = day.key === todayKey;
                    return (
                      <button
                        key={day.key}
                        type="button"
                        data-day-key={day.key}
                        onPointerDown={(ev) =>
                          selectDay(day.key, ev.clientX, ev.clientY)
                        }
                        onKeyDown={(ev) => handleDayKeyDown(ev, day.key, index)}
                        aria-pressed={inBand}
                        aria-label={`${day.date.toLocaleDateString('en-US', {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                        })}, ${dayEvents.length} meeting${dayEvents.length === 1 ? '' : 's'}`}
                        className={`relative z-10 flex flex-col items-center justify-center gap-1 rounded-[12px] py-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1F6E5C] ${
                          isEndpoint
                            ? 'apple-glass-ribbon-chip'
                            : inBand
                              ? 'text-[#123F35]'
                              : 'text-[#2A3B36] hover:bg-[#15201D]/[0.04]'
                        }`}
                      >
                        {rippleTick && rippleTick.key === day.key && !calmMotion && (
                          <motion.span
                            key={rippleTick.tick}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 top-1/2 h-9 w-9 rounded-full border border-[#1F6E5C]/45"
                            initial={{ scale: 0.4, opacity: 0.5, x: '-50%', y: '-50%' }}
                            animate={{ scale: 2.6, opacity: 0, x: '-50%', y: '-50%' }}
                            transition={{ duration: 0.62, ease: 'easeOut' }}
                          />
                        )}

                        <motion.span
                          key={isEndpoint ? 'chip' : isToday ? 'today' : 'plain'}
                          initial={!calmMotion && isEndpoint ? { scale: 0.6 } : false}
                          animate={{ scale: 1 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                          className={`text-[13px] tabular-nums ${
                            isEndpoint
                              ? 'font-semibold'
                              : isToday
                                ? 'font-semibold text-[#1F6E5C] rounded-full px-1.5 ring-1 ring-[#1F6E5C]/40'
                                : 'font-medium'
                          }`}
                        >
                          {day.date.getDate()}
                        </motion.span>
                        <span className="flex h-1.5 items-center gap-0.5" aria-hidden="true">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <span
                              key={ev.id}
                              className={`h-1.5 w-1.5 rounded-full ${
                                isEndpoint ? 'bg-white/90' : 'bg-[#1F6E5C]/70'
                              }`}
                            />
                          ))}
                          {dayEvents.length > 3 && (
                            <span
                              className={`text-[9px] font-semibold ${
                                isEndpoint ? 'text-white/90' : 'text-[#5B6E68]'
                              }`}
                            >
                              +{dayEvents.length - 3}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
              <button
                type="button"
                onClick={() => {
                  setCalendarOpen(false);
                  openView('week');
                }}
                className="mt-2 flex w-full items-center justify-between gap-2 border-t border-[#15201D]/[0.06] px-1 pt-2.5 text-left transition-colors hover:text-[#1F6E5C] cursor-pointer"
              >
                <span className="truncate text-[12px] font-medium text-[#15201D]">
                  {detailHeading}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#5B6E68]" aria-hidden="true" />
              </button>
            </div>

            {/* One soft light sweep as the panel lands. */}
            {!calmMotion && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-[20px]"
              >
                <motion.span
                  className="absolute inset-y-0 left-0 w-1/2"
                  style={{
                    background:
                      'linear-gradient(100deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0) 100%)',
                  }}
                  initial={{ x: '-110%', opacity: 0.9 }}
                  animate={{ x: '240%', opacity: 0 }}
                  transition={{ duration: 0.9, ease: 'easeOut', delay: 0.12 }}
                />
              </span>
            )}

            {/* The hem: a water line that swings once, then settles and fades. */}
            {!calmMotion && (
              <motion.svg
                aria-hidden="true"
                viewBox="0 0 460 12"
                preserveAspectRatio="none"
                className="pointer-events-none absolute bottom-0 left-0 h-3 w-full"
              >
                <motion.path
                  fill="none"
                  stroke="rgba(31, 110, 92, 0.28)"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  initial={{
                    d: 'M0 3 C 70 13, 140 -5, 210 6 S 350 12, 460 2',
                    opacity: 1,
                  }}
                  animate={{
                    d: 'M0 3 C 70 3, 140 3, 210 3 S 350 3, 460 3',
                    opacity: 0,
                  }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                />
              </motion.svg>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>



        {/* 3B. Content slot: one floating panel beside the rail, never a permanent column */}
        <AnimatePresence>
          {railPanel !== 'none' && (
            <motion.div
              key="content-panel"
              data-no-ripple
              initial={calmMotion ? { opacity: 0 } : { opacity: 0, x: -12, scale: 0.985 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={
                calmMotion
                  ? { opacity: 0, transition: { duration: 0.15 } }
                  : { opacity: 0, x: -8, scale: 0.985, transition: { duration: 0.18, ease: 'easeIn' } }
              }
              transition={calmMotion ? { duration: 0.15 } : { type: 'spring', stiffness: 320, damping: 30 }}
              className={'pointer-events-auto absolute z-20 flex min-h-0 flex-col gap-3 left-14 right-3 bottom-24 max-h-[62vh] sm:bottom-auto sm:left-16 sm:right-auto sm:top-16 sm:max-h-[calc(100vh-8rem)] ' + (railPanel === 'graph' ? 'sm:w-[720px]' : 'sm:w-[440px]')}
            >
              {railPanel === 'projects' ? (
                <div className="apple-glass-sheet flex min-h-0 w-full flex-col overflow-hidden rounded-[24px]">
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#15201D]/[0.07] px-4 py-3">
                    <div className="text-[13px] font-semibold text-[#15201D]">Projects</div>
                    <button
                      type="button"
                      onClick={() => setRailPanel('none')}
                      aria-label="Close projects"
                      className="rounded-lg p-1.5 text-[#6E807A] hover:bg-[#15201D]/[0.06] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="ambient-scroll min-h-0 flex-1 overflow-y-auto p-3">
          {/* Projects List (Live Drag-and-Drop Targets!) */}
          <div className="mt-5 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between px-2.5 pb-1.5">
              <span className="text-[11px] font-semibold tracking-wide text-[#6E807A]">
                Projects
              </span>
              <button
                type="button"
                onClick={() => setShowNewProjectInput((prev) => !prev)}
                title="New project"
                aria-label="New project"
                className="rounded-md p-0.5 text-[#6E807A] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <AnimatePresence initial={false}>
              {showNewProjectInput && (
                <motion.form
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  onSubmit={(e) => void handleCreateProjectSubmit(e)}
                  className="mb-2 overflow-hidden px-1 space-y-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newProjectTitle}
                    onChange={(e) => setNewProjectTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setShowNewProjectInput(false);
                    }}
                    placeholder="Project name (e.g. MA Thesis)…"
                    className="w-full rounded-xl border border-[#1F6E5C]/30 bg-white/90 px-2.5 py-1.5 text-[12.5px] text-[#15201D] placeholder:text-[#869791] focus:outline-none focus:ring-2 focus:ring-[#1F6E5C]/20"
                  />
                  <input
                    type="text"
                    value={newProjectTopics}
                    onChange={(e) => setNewProjectTopics(e.target.value)}
                    placeholder="Topics for AI (e.g. linguistics, draft)…"
                    className="w-full rounded-xl border border-[#15201D]/12 bg-white/80 px-2.5 py-1 text-[11.5px] text-[#15201D] placeholder:text-[#8E9E98] focus:border-[#1F6E5C] focus:outline-none"
                  />
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setShowNewProjectInput(false)}
                      className="rounded-lg px-2 py-0.5 text-[11px] text-[#647871] hover:bg-black/[0.05] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isBusy || !newProjectTitle.trim()}
                      className="rounded-lg bg-[#1F6E5C] px-2.5 py-0.5 text-[11px] font-medium text-white disabled:opacity-40 cursor-pointer"
                    >
                      Add Koi
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            <div className="flex-1 overflow-y-auto ambient-scroll space-y-0.5 pr-0.5">
              {projects.length === 0 ? (
                <p className="px-2.5 py-2 text-[12px] text-[#7A8C86] leading-relaxed">
                  Add a project to spawn its koi in the pond and route dropped files to it.
                </p>
              ) : (
                projects.map((proj, idx) => {
                  const active = navView === `project:${proj.id}`;
                  const isDropHovered = dragHoverProjectId === proj.id;
                  const palette = KOI_PALETTES[idx % KOI_PALETTES.length];
                  const count = projectItemCountById[proj.id] ?? 0;

                  return (
                    <button
                      key={proj.id}
                      type="button"
                      title={`${proj.title} · ${palette.name} Koi (${count} linked items)`}
                      onClick={() => openView(`project:${proj.id}`)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragHoverProjectId(proj.id);
                      }}
                      onDragLeave={() => {
                        setDragHoverProjectId((curr) => (curr === proj.id ? null : curr));
                      }}
                      onDrop={(e) => handleProjectRowDrop(e, proj.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] font-medium transition-all cursor-pointer ${
                        isDropHovered
                          ? 'bg-[#1F6E5C]/20 text-[#10382F] ring-2 ring-[#1F6E5C]/60'
                          : active
                            ? 'bg-[#1F6E5C]/12 text-[#123F35]'
                            : 'text-[#3F514C] hover:bg-[#15201D]/[0.045] hover:text-[#15201D]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-white/80"
                          style={{ backgroundColor: palette.dotColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{proj.title}</span>
                      </span>
                      {count > 0 && (
                        <span className="text-[11px] tabular-nums text-[#788A84] shrink-0">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

                  </div>
                </div>
              ) : railPanel === 'settings' ? (
                <div className="apple-glass-sheet flex min-h-0 w-full flex-col overflow-hidden rounded-[24px]">
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#15201D]/[0.07] px-4 py-3">
                    <div className="text-[13px] font-semibold text-[#15201D]">Sync &amp; Pond</div>
                    <button
                      type="button"
                      onClick={() => setRailPanel('none')}
                      aria-label="Close settings"
                      className="rounded-lg p-1.5 text-[#6E807A] hover:bg-[#15201D]/[0.06] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="ambient-scroll min-h-0 flex-1 overflow-y-auto p-3 space-y-1">
                    <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#6E807A]">
                      Readability
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={largerInterface}
                      onClick={() => setLargerInterface((value) => !value)}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] cursor-pointer"
                    >
                      <span>Larger interface</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${largerInterface ? 'bg-[#1F6E5C] text-white' : 'bg-[#15201D]/[0.07] text-[#5B6E68]'}`}>
                        {largerInterface ? 'On' : 'Off'}
                      </span>
                    </button>
                    <div className="my-1 border-t border-[#15201D]/[0.07]" />
                    <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#6E807A]">
                      Local Sync
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRailPanel('none');
                        void onSyncCalendar();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] disabled:opacity-50 cursor-pointer"
                    >
                      <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>Sync Mac Calendar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowFolderScanInput((prev) => !prev)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] cursor-pointer"
                    >
                      <FolderSearch className="h-3.5 w-3.5 text-[#1F6E5C] shrink-0" />
                      <span>Scan Local Folder…</span>
                    </button>

                    {showFolderScanInput && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!folderPathInput.trim() || isBusy) return;
                          setRailPanel('none');
                          setShowFolderScanInput(false);
                          void onScanFolder(folderPathInput.trim(), activeProjectId || undefined);
                        }}
                        className="px-2 pb-1.5 space-y-1.5"
                      >
                        <input
                          type="text"
                          value={folderPathInput}
                          onChange={(e) => setFolderPathInput(e.target.value)}
                          placeholder="~/Documents"
                          className="w-full rounded-lg border border-black/10 bg-white px-2.5 py-1 font-mono text-[11px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="w-full rounded-lg bg-[#1F6E5C] py-1 text-[11.5px] font-medium text-white hover:bg-[#18594A] cursor-pointer"
                        >
                          Scan Folder
                        </button>
                      </form>
                    )}

                    {totalWatchedPeople > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRailPanel('none');
                          void onSyncMail();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                        <span>Sync Apple Mail</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-[#15201D]/[0.07]" />
                    <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#6E807A]">
                      Atmosphere
                    </div>

                    <button
                      type="button"
                      onClick={onToggleStillWater}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Waves className="h-3.5 w-3.5 text-[#1F6E5C]" />
                        <span>Still Water</span>
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          stillWater
                            ? 'bg-[#1F6E5C] text-white'
                            : 'bg-[#15201D]/[0.07] text-[#5B6E68]'
                        }`}
                      >
                        {stillWater ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={onTogglePondSound}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {pondSoundEnabled ? (
                          <Volume2 className="h-3.5 w-3.5 text-[#1F6E5C]" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5 text-[#6E807A]" />
                        )}
                        <span>Hear the Pond</span>
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          pondSoundEnabled
                            ? 'bg-[#1F6E5C] text-white'
                            : 'bg-[#15201D]/[0.07] text-[#5B6E68]'
                        }`}
                      >
                        {pondSoundEnabled ? 'On' : 'Off'}
                      </span>
                    </button>

                    <div className="my-1 border-t border-[#15201D]/[0.07]" />
                    <div className="px-2.5 py-1.5 text-[11px] text-[#5B6E68] space-y-0.5">
                      <div className="flex items-center gap-1.5 font-medium text-[#15201D]">
                        <Cpu className="h-3 w-3 text-[#1F6E5C]" />
                        <span>
                          {aiStatus?.ollamaReachable
                            ? `Ollama · ${aiStatus.model ?? 'qwen3.5:4b'}`
                            : 'Local Relate Fallback'}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#7A8C86]">
                        Vault: ~/AmbientVault
                      </div>
                    </div>

                    {graph.nodes.length > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRailPanel('none');
                          if (
                            window.confirm(
                              'Clear all items from your private My Week workspace?'
                            )
                          ) {
                            void onClearPersonal();
                          }
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear My Week</span>
                      </button>
                    )}
                    <div className="my-1 border-t border-[#15201D]/[0.07]" />
                    <button
                      type="button"
                      onClick={() => setIdleFadeEnabled((prev) => !prev)}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-[#15201D] hover:bg-[#15201D]/[0.05] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Eye className="h-3.5 w-3.5 text-[#6E807A]" />
                        <span>Fade controls when idle</span>
                      </span>
                      <span className={'rounded-full px-2 py-0.5 text-[10.5px] font-semibold ' + (idleFadeEnabled ? 'bg-[#1F6E5C] text-white' : 'bg-[#15201D]/[0.07] text-[#5B6E68]')}>
                        {idleFadeEnabled ? 'On' : 'Off'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={onSwitchToDemo}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-[#4C5D57] hover:bg-[#15201D]/[0.045] hover:text-[#15201D] cursor-pointer"
                    >
                      <span>Hackathon Demo</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[#788A84]" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : navView === 'graph' ? (
            /* "Beneath the Surface" — Pond shines right through behind frosted Relate nodes */
            <div className="flex-1 min-h-0">
              <ContextGraphPanel
                surface="pond"
                nodes={graph.nodes}
                relationships={graph.relationships}
                selectedNodeId={selectedNodeId}
                activeNudge={activeGraphNudge}
                neighborhood={neighborhood}
                inspectorOpen={inspectorOpenInGraph}
                onInspectorOpenChange={onInspectorOpenInGraphChange}
                onSelectNode={onSelectGraphNode}
                onClearNudgeFocus={onClearGraphNudgeFocus}
                pathBadgeLabel="Connection path active"
                onCanvasRipple={(nx, ny) => onTriggerRipple(nx, ny, 'soft', true)}
              />
            </div>
          ) : (
            /* Calm Frosted Apple Sheet centered cleanly with breathing pond margins around it */
            <main
              data-no-ripple
              className="apple-glass-sheet flex-1 min-h-0 w-full overflow-y-auto ambient-scroll rounded-[24px] px-5 py-5"
            >
              <div className="mx-auto max-w-[700px] space-y-6">
                {/* Editorial View Heading */}
                <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[#15201D]/[0.07]">
                  <div>
                    <div className="text-[12px] font-medium text-[#647871]">
                      {navView === 'week'
                        ? todayFormatted
                        : navView === 'inbox'
                          ? 'Unassigned captures'
                          : navView === 'files'
                            ? 'Local Vault · ~/AmbientVault'
                            : 'Project Space'}
                    </div>
                    <h1 className="mt-0.5 font-editorial text-[34px] leading-[1.08] text-[#15201D]">
                      {navView === 'week' ? (
                        <>
                          This <em>Week</em>
                        </>
                      ) : navView === 'inbox' ? (
                        'Inbox'
                      ) : navView === 'files' ? (
                        <>
                          Organized <em>Files</em>
                        </>
                      ) : (
                        activeProject?.title ?? 'Project'
                      )}
                    </h1>
                  </div>

                  <div className="flex items-center gap-2">
                    {navView === 'week' && events.length === 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onSyncCalendar()}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1F6E5C] px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#18594A] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Sync Mac Calendar</span>
                      </button>
                    )}

                    {(navView === 'week' || activeProject) && (
                      <button
                        type="button"
                        onClick={() => setShowAddMeeting((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#15201D]/[0.1] bg-white/80 px-3 py-1.5 text-[12.5px] font-medium text-[#2A3B36] hover:bg-white transition-colors cursor-pointer"
                      >
                        <CalendarPlus className="h-3.5 w-3.5 text-[#1F6E5C]" aria-hidden="true" />
                        <span>{showAddMeeting ? 'Cancel' : 'New Meeting'}</span>
                      </button>
                    )}

                    {activeProject && (
                      <button
                        type="button"
                        onClick={() => setShowAddPerson((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#15201D]/[0.1] bg-white/80 px-3 py-1.5 text-[12.5px] font-medium text-[#2A3B36] hover:bg-white transition-colors cursor-pointer"
                      >
                        <UserPlus className="h-3.5 w-3.5 text-[#1F6E5C]" aria-hidden="true" />
                        <span>Watch Person</span>
                      </button>
                    )}
                  </div>
                </header>

                {/* Inline New Meeting Form */}
                <AnimatePresence initial={false}>
                  {showAddMeeting && (
                    <motion.form
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      onSubmit={(e) => void handleCreateMeetingSubmit(e)}
                      className="overflow-hidden rounded-2xl border border-[#15201D]/[0.08] bg-white/80 p-4 space-y-3"
                    >
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          required
                          value={meetingTitle}
                          onChange={(e) => setMeetingTitle(e.target.value)}
                          placeholder="Meeting title"
                          className="rounded-xl border border-[#15201D]/12 bg-white px-3 py-2 text-[13px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                        <input
                          type="datetime-local"
                          required
                          value={meetingStartsAt}
                          onChange={(e) => setMeetingStartsAt(e.target.value)}
                          className="rounded-xl border border-[#15201D]/12 bg-white px-3 py-2 text-[12.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={meetingLocation}
                          onChange={(e) => setMeetingLocation(e.target.value)}
                          placeholder="Room or call link (optional)"
                          className="flex-1 rounded-xl border border-[#15201D]/12 bg-white px-3 py-1.5 text-[12.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isBusy || !meetingTitle.trim()}
                          className="rounded-full bg-[#1F6E5C] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#18594A] disabled:opacity-40 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Active Project Topic Hints & Watched People Strip */}
                {activeProject && (
                  <section className="space-y-2.5">
                    {/* 1-Line AI Sorting Topics / Keywords */}
                    <div className="flex flex-wrap items-center gap-2">
                      {editingProjectTopics ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void onUpdateItem(activeProject.id, {
                              content: projectTopicDraft.trim(),
                            }).then(() => setEditingProjectTopics(false));
                          }}
                          className="flex w-full items-center gap-2"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={projectTopicDraft}
                            onChange={(e) => setProjectTopicDraft(e.target.value)}
                            placeholder="AI sorting topics (e.g. corpus linguistics, literature review, chapters, methodology)…"
                            className="flex-1 rounded-xl border border-[#1F6E5C]/30 bg-white px-3 py-1.5 text-[12.5px] text-[#15201D] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="rounded-full bg-[#1F6E5C] px-3 py-1 text-[11.5px] font-medium text-white cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingProjectTopics(false)}
                            className="rounded-full px-2 py-1 text-[11.5px] text-[#647871] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditingProjectTopics(true)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#15201D]/[0.04] px-3 py-1 text-[11.5px] text-[#5B6E68] hover:bg-[#15201D]/[0.08] hover:text-[#15201D] transition-colors cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3 text-[#1F6E5C]" aria-hidden="true" />
                          <span>
                            {activeProject.description
                              ? `AI topics: ${activeProject.description}`
                              : 'Add AI sorting keywords so your koi recognizes related papers…'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeProject.watchedPeople.length === 0 ? (
                        <span className="text-[12.5px] text-[#6E807A]">
                          No watched people yet — add teammates so their emails and notes route here automatically.
                        </span>
                      ) : (
                        activeProject.watchedPeople.map((person) => (
                          <span
                            key={person.id}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#1F6E5C]/20 bg-[#1F6E5C]/[0.08] pl-3 pr-1.5 py-1 text-[12px] font-medium text-[#164A3E]"
                          >
                            <span>{person.name}</span>
                            {person.email && (
                              <span className="text-[11px] text-[#4C6E65]">
                                {person.email}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onDeleteItem(person.id)}
                              aria-label={`Remove ${person.name}`}
                              className="rounded-full p-0.5 text-[#4C6E65] hover:bg-[#1F6E5C]/15 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    <AnimatePresence initial={false}>
                      {showAddPerson && (
                        <motion.form
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          onSubmit={(e) => void handleAddPersonSubmit(e)}
                          className="flex flex-wrap items-center gap-2 overflow-hidden pt-1"
                        >
                          <input
                            type="text"
                            value={personName}
                            onChange={(e) => setPersonName(e.target.value)}
                            placeholder="Person name"
                            className="flex-1 min-w-[140px] rounded-xl border border-[#15201D]/12 bg-white px-3 py-1.5 text-[12.5px] focus:border-[#1F6E5C] focus:outline-none"
                          />
                          <input
                            type="email"
                            value={personEmail}
                            onChange={(e) => setPersonEmail(e.target.value)}
                            placeholder="email@domain.com (optional)"
                            className="flex-1 min-w-[180px] rounded-xl border border-[#15201D]/12 bg-white px-3 py-1.5 text-[12.5px] focus:border-[#1F6E5C] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isBusy || (!personName.trim() && !personEmail.trim())}
                            className="rounded-full bg-[#1F6E5C] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#18594A] disabled:opacity-40 cursor-pointer"
                          >
                            Add
                          </button>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </section>
                )}

                {isLoading ? (
                  <div className="space-y-3 py-6 animate-pulse">
                    <div className="h-4 w-44 rounded-full bg-[#15201D]/10" />
                    <div className="h-14 w-full rounded-2xl bg-[#15201D]/[0.05]" />
                    <div className="h-14 w-full rounded-2xl bg-[#15201D]/[0.05]" />
                  </div>
                ) : navView === 'week' ? (
                  /* ==================== THIS WEEK VIEW ==================== */
                  <div className="space-y-7">
                    {/* Needs Attention (Live Relate Connections) */}
                    {nudges.length > 0 && (
                      <section className="space-y-2">
                        <h2 className="px-1 text-[11.5px] font-semibold tracking-wide text-[#647871]">
                          Needs Attention · {nudges.length}
                        </h2>
                        <div className="divide-y divide-[#15201D]/[0.06] rounded-2xl border border-[#15201D]/[0.07] bg-white/65">
                          {nudges.map((nudge) => {
                            const primary = nodesById.get(nudge.primaryNodeId);
                            return (
                              <div
                                key={nudge.id}
                                className="flex items-start justify-between gap-3 px-4 py-3.5"
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void onResolveRisk(nudge)}
                                    title={nudge.resolutionAction?.label ?? 'Mark resolved'}
                                    className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[#1F6E5C]/40 text-transparent hover:bg-[#1F6E5C] hover:text-white transition-colors cursor-pointer"
                                  >
                                    <Check className="h-2.5 w-2.5" aria-hidden="true" />
                                  </button>
                                  <div
                                    className={`min-w-0 ${primary ? 'cursor-pointer' : ''}`}
                                    onClick={() => primary && openInspector(primary)}
                                  >
                                    <div className="text-[13.5px] font-medium text-[#15201D] leading-snug hover:text-[#1F6E5C] transition-colors">
                                      {nudge.title}
                                    </div>
                                    <p className="mt-0.5 text-[12px] text-[#5B6E68] leading-relaxed">
                                      {nudge.suggestion}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectGraphNode(nudge.primaryNodeId, false);
                                    openView('graph');
                                  }}
                                  className="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#1F6E5C] hover:bg-[#1F6E5C]/10 transition-colors cursor-pointer"
                                >
                                  Trace
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Meetings for the visible week, or for the selected day / span */}
                    <section className="space-y-2.5">
                      <h2 className="px-1 text-[11.5px] font-semibold tracking-wide text-[#647871]">
                        {detailHeading}
                      </h2>
                      {events.length === 0 && activeWorkItems.length === 0 ? (
                        <div className="rounded-3xl border border-dashed border-[#15201D]/12 bg-white/45 px-8 py-12 text-center">
                          <div className="mx-auto mb-3 flex justify-center">
                            <AmbientOrb
                              phase={pondPhase}
                              size="md"
                              ollamaActive={aiStatus?.ollamaReachable}
                            />
                          </div>
                          <h3 className="font-editorial text-[26px] text-[#15201D]">
                            Still water, clear week.
                          </h3>
                          <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-[#5B6E68]">
                            Drop any file anywhere onto the pond, sync your Mac Calendar, or ask Ambient below to start organizing your week.
                          </p>
                        </div>
                      
                      ) : events.length === 0 ? (
                        <p className="px-1 text-[13px] text-[#6E807A]">
                          No meetings scheduled yet — sync your Mac Calendar or click New Meeting above.
                        </p>
                      
                      ) : selectedEvents.length === 0 ? (
                        <p className="px-1 text-[13px] text-[#6E807A]">
                          {selectedRange
                            ? 'Nothing scheduled on this day — pick another day or step the week.'
                            : 'No meetings this week — sync your Mac Calendar, click New Meeting above, or step the week.'}
                        </p>
                      ) : (
                        <div className="space-y-2.5">{selectedEvents.map(renderMeetingCard)}</div>
                      )}

                      {undatedEvents.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <h3 className="px-1 text-[11px] font-semibold tracking-wide text-[#6E807A]">
                            Undated · {undatedEvents.length}
                          </h3>
                          <div className="space-y-2.5">{undatedEvents.map(renderMeetingCard)}</div>
                        </div>
                      )}
                    </section>

                    {/* Recent Notes, Files & Tasks */}
                    {activeWorkItems.length > 0 && (
                      <section className="space-y-1.5">
                        <h2 className="px-1 text-[11.5px] font-semibold tracking-wide text-[#647871]">
                          Active Notes, Tasks & Files
                        </h2>
                        <div className="divide-y divide-[#15201D]/[0.05]">
                          {activeWorkItems.map(renderItemRow)}
                        </div>
                      </section>
                    )}
                  </div>
                ) : navView === 'inbox' ? (
                  /* ==================== INBOX VIEW ==================== */
                  <div className="space-y-2">
                    {inboxItems.length === 0 ? (
                      <div className="rounded-3xl border border-dashed border-[#15201D]/12 bg-white/45 px-8 py-12 text-center">
                        <h3 className="font-editorial text-[24px] text-[#15201D]">
                          Inbox is clear.
                        </h3>
                        <p className="mt-1 text-[13px] text-[#5B6E68]">
                          Drop a file or type a quick thought below whenever something crosses your mind.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-[#15201D]/[0.05]">
                        {inboxItems.map(renderItemRow)}
                      </div>
                    )}
                  </div>
                ) : navView === 'files' ? (
                  /* ==================== VAULT FILES VIEW ==================== */
                  <div className="space-y-2">
                    {vaultFileItems.length === 0 ? (
                      <div className="rounded-3xl border border-dashed border-[#15201D]/12 bg-white/45 px-8 py-12 text-center">
                        <h3 className="font-editorial text-[24px] text-[#15201D]">
                          No files organized yet.
                        </h3>
                        <p className="mx-auto mt-1 max-w-sm text-[13px] text-[#5B6E68]">
                          Drag any PDF, slide deck, note, or email onto the window — Ambient will copy it safely into <code className="font-mono text-[11.5px]">~/AmbientVault</code> and link it here.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-[#15201D]/[0.05]">
                        {vaultFileItems.map(renderItemRow)}
                      </div>
                    )}
                  </div>
                ) : (
                  /* ==================== PROJECT VIEW ==================== */
                  <div className="space-y-6">
                    {projectConnectedNodes.meetings.length > 0 && (
                      <section className="space-y-2">
                        <h2 className="px-1 text-[11.5px] font-semibold tracking-wide text-[#647871]">
                          Project Meetings
                        </h2>
                        <div className="space-y-2">
                          {projectConnectedNodes.meetings.map((ev) => (
                            <div
                              key={ev.id}
                              onClick={() => openInspector(ev)}
                              className="flex items-center justify-between rounded-2xl border border-[#15201D]/[0.07] bg-white/65 px-4 py-3 hover:bg-white/90 cursor-pointer"
                            >
                              <div>
                                <div className="text-[11.5px] font-medium text-[#1F6E5C]">
                                  {formatDayHeading(
                                    typeof ev.properties.startsAt === 'string'
                                      ? ev.properties.startsAt
                                      : undefined
                                  )}
                                </div>
                                <div className="text-[14px] font-semibold text-[#15201D]">
                                  {ev.title}
                                </div>
                              </div>
                              <div
                                className="flex items-center gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  disabled={isQuerying}
                                  onClick={() => handlePrepMeeting(ev)}
                                  className="inline-flex items-center gap-1 rounded-full border border-[#1F6E5C]/20 bg-[#1F6E5C]/[0.07] px-2.5 py-1 text-[11.5px] font-medium text-[#165446] hover:bg-[#1F6E5C]/15 cursor-pointer"
                                >
                                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                                  <span>Prep</span>
                                </button>
                                <ArrowUpRight className="h-4 w-4 text-[#788A84]" />
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    <section className="space-y-1.5">
                      <h2 className="px-1 text-[11.5px] font-semibold tracking-wide text-[#647871]">
                        Files, Notes & Tasks
                      </h2>
                      {projectConnectedNodes.items.length === 0 ? (
                        <div className="rounded-3xl border border-dashed border-[#15201D]/12 bg-white/45 px-8 py-10 text-center">
                          <p className="text-[13px] text-[#5B6E68]">
                            Drag a file directly onto <strong>{activeProject?.title}</strong> in the sidebar or drop it anywhere here to file it into this project.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-[#15201D]/[0.05]">
                          {projectConnectedNodes.items.map(renderItemRow)}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </main>
              )}
            </motion.div>
          )}
        </AnimatePresence>


          {/* 3C. Floating macOS "File It" Glass Sheet (Smart Organize Proposal + Multi-File Queue) */}
          <AnimatePresence>
            {(isTriaging || triageProposal || isBatchFiling) && (
              <motion.div
                data-no-ripple
                initial={{ opacity: 0, y: 18, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="pointer-events-auto absolute bottom-24 left-0 right-0 z-40 mx-auto w-[min(560px,calc(100vw-2rem))]"
              >
                <div className="apple-glass-popover rounded-[24px] p-5">
                  {isBatchFiling || (isTriaging && !triageProposal) ? (
                    <div className="flex items-center gap-3.5 py-1">
                      <AmbientOrb
                        phase="thinking"
                        size="sm"
                        ollamaActive={aiStatus?.ollamaReachable}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-semibold text-[#15201D]">
                          {batchStatus
                            ? batchStatus
                            : queueTotal > 1
                              ? `Reading file ${queuePosition} of ${queueTotal}…`
                              : aiStatus?.ollamaReachable
                                ? `Reading & analyzing with ${aiStatus.model ?? 'qwen3.5:4b'}…`
                                : 'Reading file & matching against your week…'}
                        </div>
                        <div className="text-[12px] text-[#5B6E68]">
                          Extracting text, choosing the vault folder, and checking for follow-up tasks.
                        </div>
                      </div>
                    </div>
                  ) : (
                    triageProposal && (
                      <form onSubmit={(e) => void handleApproveTriage(e)} className="space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <AmbientOrb
                              phase="idle"
                              size="sm"
                              ollamaActive={aiStatus?.ollamaReachable}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-semibold text-[#15201D]">
                                  File into Ambient
                                </span>
                                {queueTotal > 1 && (
                                  <span className="rounded-full bg-[#15201D]/[0.08] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#15201D] tabular-nums">
                                    {queuePosition} / {queueTotal}
                                  </span>
                                )}
                                {attachedFile && (
                                  <span className="truncate max-w-[190px] rounded-full bg-[#1F6E5C]/10 px-2 py-0.5 text-[11px] font-medium text-[#165446]">
                                    {attachedFile.name}
                                  </span>
                                )}
                                <span className="text-[11px] text-[#6E807A]">
                                  ·{' '}
                                  {triageProposal.provider === 'ollama'
                                    ? triageProposal.model ?? 'qwen3.5:4b'
                                    : 'Local Relate'}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[12px] text-[#4C5D57] leading-relaxed">
                                {triageProposal.reasoning}
                              </p>
                              {triageProposal.extractedPreview && (
                                <p className="mt-1 line-clamp-2 rounded-xl bg-[#15201D]/[0.035] px-2.5 py-1.5 text-[11px] text-[#5B6E68] leading-relaxed">
                                  <span className="font-semibold text-[#1F6E5C]">Read from file: </span>
                                  {triageProposal.extractedPreview}
                                </p>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => clearTriageState(true)}
                            aria-label="Close filing sheet"
                            className="rounded-full p-1 text-[#6E807A] hover:bg-black/[0.06] cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                            Title
                            <input
                              type="text"
                              required
                              value={triageTitle}
                              onChange={(e) => setTriageTitle(e.target.value)}
                              className="w-full rounded-xl border border-[#15201D]/12 bg-white/90 px-3 py-1.5 text-[12.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                            />
                          </label>
                          <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                            Vault Folder
                            <input
                              type="text"
                              value={triageFolder}
                              onChange={(e) => setTriageFolder(e.target.value)}
                              placeholder="Projects/Name or Inbox"
                              className="w-full rounded-xl border border-[#15201D]/12 bg-white/90 px-3 py-1.5 font-mono text-[11.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                            />
                          </label>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                            Project
                            <select
                              value={triageProjectChoice}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTriageProjectChoice(val);
                                const matched = projects.find((p) => p.id === val);
                                if (matched) {
                                  const safe = matched.title.replace(/[^\w\s-]/g, '').trim();
                                  if (safe) setTriageFolder(`Projects/${safe}`);
                                }
                                // Immediately let the newly selected project's koi glide over to the feed!
                                setFeedState((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        status: matched ? 'claimed' : 'floating',
                                        targetProjectId: matched?.id,
                                      }
                                    : prev
                                );
                              }}
                              className="w-full rounded-xl border border-[#15201D]/12 bg-white/90 px-2.5 py-1.5 text-[12.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                            >
                              <option value="">Inbox (no project)</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.title}
                                </option>
                              ))}
                              <option value={CREATE_NEW_PROJECT_SENTINEL}>
                                + Create new project…
                              </option>
                            </select>
                          </label>

                          <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                            Meeting
                            <select
                              value={triageEventId}
                              onChange={(e) => setTriageEventId(e.target.value)}
                              className="w-full rounded-xl border border-[#15201D]/12 bg-white/90 px-2.5 py-1.5 text-[12.5px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                            >
                              <option value="">None</option>
                              {events.map((ev) => (
                                <option key={ev.id} value={ev.id}>
                                  {ev.title}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {triageProjectChoice === CREATE_NEW_PROJECT_SENTINEL && (
                          <input
                            type="text"
                            required
                            value={triageNewProjectName}
                            onChange={(e) => {
                              setTriageNewProjectName(e.target.value);
                              const safe = e.target.value.replace(/[^\w\s-]/g, '').trim();
                              if (safe) setTriageFolder(`Projects/${safe}`);
                            }}
                            placeholder="New project name…"
                            className="w-full rounded-xl border border-[#1F6E5C]/30 bg-white px-3 py-1.5 text-[12.5px] text-[#15201D] focus:outline-none"
                          />
                        )}

                        {triageProposal.suggestedTasks.length > 0 && (
                          <div className="rounded-2xl bg-[#15201D]/[0.035] px-3.5 py-2.5 space-y-1.5">
                            <div className="text-[11px] font-semibold text-[#5B6E68]">
                              Suggested Follow-ups
                            </div>
                            {triageProposal.suggestedTasks.map((taskText, idx) => (
                              <label
                                key={idx}
                                className="flex items-start gap-2 text-[12px] text-[#15201D] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={triageSelectedTasks[idx] !== false}
                                  onChange={(e) =>
                                    setTriageSelectedTasks((prev) => ({
                                      ...prev,
                                      [idx]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 rounded accent-[#1F6E5C]"
                                />
                                <span>{taskText}</span>
                              </label>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const label = attachedFile
                                ? `file "${attachedFile.name}"`
                                : `"${triageTitle || triageProposal.title}"`;
                              setInspectingNodeId(null);
                              onAiPaneOpenChange(true);
                              void onSendQuestion(
                                `Help me decide where to organize ${label} and what tasks to add for my week.`
                              );
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-[#4C5D57] hover:bg-[#15201D]/[0.06] cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Discuss</span>
                          </button>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {fileQueue.length > 0 ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void advanceFileQueue(fileQueue, queuePosition + 1)
                                  }
                                  className="rounded-full px-3 py-1.5 text-[12px] font-medium text-[#647871] hover:bg-[#15201D]/[0.05] cursor-pointer"
                                >
                                  Skip
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleAutoFileAllRemaining()}
                                  className="rounded-full border border-[#1F6E5C]/25 bg-[#1F6E5C]/[0.08] px-3 py-1.5 text-[12px] font-medium text-[#165446] hover:bg-[#1F6E5C]/15 disabled:opacity-40 cursor-pointer"
                                >
                                  File All ({fileQueue.length + 1})
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => clearTriageState(true)}
                                className="rounded-full px-3 py-1.5 text-[12px] font-medium text-[#647871] hover:bg-[#15201D]/[0.05] cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#1F6E5C] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#18594A] disabled:opacity-40 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {fileQueue.length > 0
                                  ? `File & Next (${fileQueue.length})`
                                  : 'File It'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </form>
                    )
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        {/* 3D. The orb: the only control at the bottom, and the way into chat */}
        <div
          data-no-ripple
          className={chromeInteractive + ' transition-opacity duration-300 ' + orbFade + ' absolute bottom-6 left-0 right-0 z-30 mx-auto flex w-full max-w-[520px] flex-col items-center gap-2 px-4'}
        >
          <AnimatePresence>
            {pondWhisper && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="rounded-full bg-[#14352E]/85 px-3.5 py-1 text-[11.5px] font-medium text-emerald-50 backdrop-blur-md shadow-sm"
              >
                {pondWhisper}
              </motion.div>
            )}
          </AnimatePresence>

          <AmbientOrb
            phase={pondPhase}
            size="md"
            ollamaActive={aiStatus?.ollamaReachable}
            onClick={() => {
              setInspectingNodeId(null);
              onAiPaneOpenChange(!aiPaneOpen);
            }}
            title="Ask Ambient (⌘K)"
          />
        </div>

        {/* 3E. Side-by-Side Frosted Right Pane (AI Chat OR Item Inspector — NO screen dimming!) */}
        <AnimatePresence initial={false}>
          {rightPaneMode !== 'closed' && (
            <motion.aside
              data-no-ripple
              key={rightPaneMode}
              initial={
                calmMotion
                  ? { opacity: 0 }
                  : rightPaneMode === 'ai'
                    ? { opacity: 0, y: 16 }
                    : { opacity: 0, x: -12 }
              }
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={
                calmMotion
                  ? { opacity: 0, transition: { duration: 0.15 } }
                  : rightPaneMode === 'ai'
                    ? { opacity: 0, y: 10, transition: { duration: 0.18, ease: 'easeIn' } }
                    : { opacity: 0, x: -8, transition: { duration: 0.18, ease: 'easeIn' } }
              }
              transition={calmMotion ? { duration: 0.15 } : { type: 'spring', stiffness: 320, damping: 30 }}
              className={'apple-glass-sheet pointer-events-auto absolute z-30 flex min-h-0 flex-col overflow-hidden rounded-[22px] ' + (rightPaneMode === 'ai' ? 'bottom-24 left-3 right-3 mx-auto w-auto max-w-[520px] max-h-[min(520px,calc(100vh-9rem))] sm:left-0 sm:right-0' : 'left-14 right-3 bottom-24 max-h-[62vh] sm:bottom-auto sm:left-16 sm:right-auto sm:top-16 sm:w-[440px] sm:max-h-[calc(100vh-8rem)]')}
            >
              {rightPaneMode === 'ai' ? (
                /* ========== SIDE-BY-SIDE AMBIENT AI PANE ========== */
                <div className="flex h-full w-full min-h-0 flex-col">
                  <div className="flex items-center justify-between gap-2 border-b border-[#15201D]/[0.07] px-4 py-3.5 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AmbientOrb
                        phase={pondPhase}
                        size="sm"
                        ollamaActive={aiStatus?.ollamaReachable}
                      />
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[#15201D] leading-tight">
                          Ambient AI
                        </div>
                        <div className="truncate text-[11px] text-[#647871]">
                          {aiStatus?.ollamaReachable
                            ? `Ollama · ${aiStatus.model ?? 'qwen3.5:4b'}`
                            : 'Local Relate Graph'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      {messages.length > 0 && (
                        <button
                          type="button"
                          onClick={onClearChatHistory}
                          title="Clear chat"
                          className="rounded-lg p-1.5 text-[#6E807A] hover:bg-[#15201D]/[0.06] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onAiPaneOpenChange(false)}
                        aria-label="Close Ambient AI"
                        className="rounded-lg p-1.5 text-[#6E807A] hover:bg-[#15201D]/[0.06] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={chatScrollRef}
                    className="flex-1 overflow-y-auto ambient-scroll px-4 py-4 space-y-3.5"
                  >
                    {messages.length === 0 ? (
                      <div className="flex h-full flex-col justify-center space-y-4 py-4">
                        <div className="text-center">
                          <h3 className="font-editorial text-[24px] text-[#15201D]">
                            Ask or <em>organize</em>
                          </h3>
                          <p className="mt-1 text-[12px] leading-relaxed text-[#5B6E68]">
                            Ask what matters before your next meeting, or tell Ambient to create projects, watch people, or add tasks.
                          </p>
                        </div>
                        <div className="space-y-1.5">
                          {starterChips.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              disabled={isQuerying}
                              onClick={() => void onSendQuestion(chip)}
                              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[#15201D]/[0.08] bg-white/70 px-3.5 py-2.5 text-left text-[12px] font-medium text-[#15201D] hover:bg-white transition-colors cursor-pointer"
                            >
                              <span>{chip}</span>
                              <ArrowUp className="h-3.5 w-3.5 shrink-0 rotate-45 text-[#7A8C86]" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        {messages.map((turn) => {
                          const isCypherOpen = expandedCypherTurns.has(turn.id);
                          return (
                            <div
                              key={turn.id}
                              className={`flex flex-col ${
                                turn.role === 'user' ? 'items-end' : 'items-start'
                              }`}
                            >
                              <div
                                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[12.5px] leading-relaxed ${
                                  turn.role === 'user'
                                    ? 'bg-[#1F6E5C] text-white'
                                    : 'border border-[#15201D]/[0.07] bg-white/85 text-[#15201D]'
                                }`}
                              >
                                {renderFormattedText(turn.text, turn.role === 'user')}

                                {turn.queryResult?.actionsTaken &&
                                  turn.queryResult.actionsTaken.length > 0 && (
                                    <div className="mt-2.5 space-y-1 rounded-xl bg-[#1F6E5C]/[0.08] px-2.5 py-2">
                                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#1F6E5C]">
                                        Updated in Relate
                                      </div>
                                      {turn.queryResult.actionsTaken.map((act, i) => (
                                        <div
                                          key={i}
                                          className="flex items-start gap-1.5 text-[11.5px] font-medium text-[#143D34]"
                                        >
                                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#1F6E5C]" />
                                          <span>{act}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                {turn.queryResult &&
                                  turn.queryResult.referencedNodeIds.length > 0 && (
                                    <div className="mt-2.5 flex flex-wrap gap-1 border-t border-[#15201D]/[0.06] pt-2">
                                      {turn.queryResult.referencedNodeIds.map((nid) => {
                                        const node = nodesById.get(nid);
                                        if (!node) return null;
                                        return (
                                          <button
                                            key={nid}
                                            type="button"
                                            onClick={() => openInspector(node)}
                                            className="inline-flex max-w-[200px] items-center gap-1 rounded-full bg-[#15201D]/[0.05] px-2 py-0.5 text-[11px] font-medium text-[#15201D] hover:bg-[#1F6E5C]/12 cursor-pointer"
                                          >
                                            <span
                                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${NODE_DOT[node.label] ?? 'bg-stone-400'}`}
                                            />
                                            <span className="truncate">{node.title}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}

                                {turn.queryResult?.cypherExecuted && (
                                  <div className="mt-2">
                                    <button
                                      type="button"
                                      onClick={() => toggleCypher(turn.id)}
                                      className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#647871] hover:text-[#15201D] cursor-pointer"
                                    >
                                      <Code2 className="h-3 w-3" />
                                      <span>{isCypherOpen ? 'Hide Cypher' : 'View Cypher'}</span>
                                    </button>
                                    {isCypherOpen && (
                                      <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-[#101A18] p-2.5 font-mono text-[10px] text-emerald-100">
                                        {turn.queryResult.cypherExecuted}
                                      </pre>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {isQuerying && (
                          <div className="inline-flex items-center gap-2 rounded-2xl border border-[#15201D]/[0.07] bg-white/80 px-3 py-2 text-[12px] text-[#4C5D57]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1F6E5C]" />
                            <span>Thinking…</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="shrink-0 border-t border-[#15201D]/[0.07] p-3">
            <form
              onSubmit={(e) => void handleBarSubmit(e)}
              className="flex w-full items-center gap-2 rounded-full border border-[#15201D]/12 bg-white/90 pl-2 pr-2 py-1.5"
            >

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  if (picked.length > 0) {
                    void processDroppedOrPickedFiles(picked, activeProjectId || undefined);
                  }
                  e.target.value = '';
                }}
              />

              <input
                ref={barInputRef}
                type="text"
                value={barInput}
                onChange={(e) => setBarInput(e.target.value)}
                placeholder="Drop a file, note, or ask Ambient…"
                className="flex-1 min-w-0 bg-transparent px-1 text-[13.5px] text-[#15201D] placeholder:text-[#788A84] focus:outline-none"
              />

              <button
                type="button"
                disabled={isBusy || isTriaging}
                onClick={() => fileInputRef.current?.click()}
                title="Attach & organize a file"
                aria-label="Attach a file"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#5B6E68] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] transition-colors cursor-pointer"
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
              </button>

              {barInput.trim().length > 0 && !looksLikeAiPrompt(barInput) && (
                <button
                  type="button"
                  disabled={isBusy || isTriaging}
                  onClick={() => {
                    const text = barInput.trim();
                    if (!text) return;
                    setTriageDraftText(text);
                    void onTriage({ text }).then((p) => {
                      if (p) applyTriageProposal(p, activeProjectId || undefined);
                    });
                  }}
                  title="Smart Organize with AI"
                  aria-label="Smart Organize with AI"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[#1F6E5C] hover:bg-[#1F6E5C]/12 transition-colors cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </button>
              )}

              <button
                type="submit"
                disabled={(!barInput.trim() && !attachedFile) || isBusy || isTriaging || isQuerying}
                aria-label="Send or capture"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                  barInput.trim() || attachedFile
                    ? 'bg-[#1F6E5C] text-white hover:bg-[#18594A]'
                    : 'bg-[#15201D]/[0.08] text-[#7A8C86]'
                }`}
              >
                {isQuerying || isTriaging ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>                  </div>
                </div>
              ) : (
                /* ========== SIDE-BY-SIDE ITEM INSPECTOR PANE ========== */
                inspectingNode && (
                  <div className="flex h-full w-full min-h-0 flex-col">
                    <div className="flex items-center justify-between gap-2 border-b border-[#15201D]/[0.07] px-4 py-3.5 shrink-0">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium capitalize text-[#647871]">
                          {String(inspectingNode.properties.kind ?? inspectingNode.label)}
                        </div>
                        <div className="truncate text-[14px] font-semibold text-[#15201D]">
                          {inspectingNode.title}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={closeInspector}
                        aria-label="Back"
                        title="Back"
                        className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-medium text-[#4C5D57] hover:bg-[#15201D]/[0.06] hover:text-[#15201D] cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span>Back</span>
                      </button>
                    </div>

                    <form
                      onSubmit={(e) => void handleSaveInspectorEdit(e)}
                      className="flex-1 overflow-y-auto ambient-scroll p-4 space-y-4"
                    >
                      {typeof inspectingNode.properties.vaultPath === 'string' && (
                        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#1F6E5C]/[0.08] px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="text-[10.5px] font-semibold text-[#1F6E5C]">
                              Stored in Local Vault
                            </div>
                            <div className="truncate font-mono text-[11px] text-[#143D34]">
                              {String(
                                inspectingNode.properties.vaultRelativePath ??
                                  inspectingNode.title
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {onOpenVaultFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onOpenVaultFile(
                                    String(inspectingNode.properties.vaultPath)
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full bg-[#1F6E5C] px-2.5 py-1 text-[11px] font-medium text-white shadow-xs hover:bg-[#18594A] cursor-pointer"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span>Open</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void onRevealVaultFile(
                                  String(inspectingNode.properties.vaultPath)
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#165446] shadow-xs hover:bg-emerald-50 cursor-pointer"
                            >
                              <FolderOpen className="h-3 w-3" />
                              <span>Finder</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                        Title
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full rounded-xl border border-[#15201D]/12 bg-white/90 px-3 py-1.5 text-[13px] text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-1 text-[11.5px] font-medium text-[#4C5D57]">
                        Notes & Content
                        <textarea
                          rows={6}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          placeholder="Add context, email text, or follow-up notes…"
                          className="w-full resize-y rounded-xl border border-[#15201D]/12 bg-white/90 px-3 py-2 text-[12.5px] leading-relaxed text-[#15201D] focus:border-[#1F6E5C] focus:outline-none"
                        />
                      </label>

                      {/* Connections in Relate */}
                      <div className="space-y-2 rounded-2xl bg-[#15201D]/[0.035] p-3">
                        <div className="text-[11px] font-semibold text-[#5B6E68]">
                          Connected in Relate
                        </div>

                        {getIncidentLinks(inspectingNode.id).length === 0 ? (
                          <p className="text-[12px] text-[#7A8C86]">
                            Not connected to any meeting or project yet.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {getIncidentLinks(inspectingNode.id).map(({ rel, other }) => (
                              <span
                                key={rel.id}
                                className="inline-flex items-center gap-1 rounded-full bg-white pl-2.5 pr-1.5 py-0.5 text-[11.5px] text-[#15201D] border border-[#15201D]/[0.07]"
                              >
                                <span className="truncate max-w-[140px] font-medium">
                                  {other.title}
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void onUnlinkItems(rel.id)}
                                  title={`Unlink (${rel.type})`}
                                  className="rounded-full p-0.5 text-[#7A8C86] hover:text-rose-700 cursor-pointer"
                                >
                                  <Unlink className="h-2.5 w-2.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 pt-1">
                          <select
                            value={linkTargetId}
                            onChange={(e) => setLinkTargetId(e.target.value)}
                            className="flex-1 min-w-0 rounded-xl border border-[#15201D]/10 bg-white px-2.5 py-1.5 text-[12px] text-[#15201D]"
                          >
                            <option value="">Connect to…</option>
                            {graph.nodes
                              .filter((n) => n.id !== inspectingNode.id)
                              .map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.label}: {n.title}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={isBusy || !linkTargetId}
                            onClick={() => {
                              if (!linkTargetId) return;
                              void onLinkItems(inspectingNode.id, linkTargetId).then(() =>
                                setLinkTargetId('')
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#1F6E5C] px-2.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-40 cursor-pointer"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#15201D]/[0.07]">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              void onDeleteItem(inspectingNode.id).then(() =>
                                setInspectingNodeId(null)
                              );
                            }}
                            className="rounded-full p-2 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title="Delete item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectGraphNode(inspectingNode.id, false);
                              setInspectingNodeId(null);
                              openView('graph');
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#15201D]/[0.05] px-3 py-1.5 text-[12px] font-medium text-[#2A3B36] hover:bg-[#15201D]/[0.1] cursor-pointer"
                          >
                            <Network className="h-3.5 w-3.5" />
                            <span>Pond Graph</span>
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#1F6E5C] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#18594A] disabled:opacity-40 cursor-pointer"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Floating Show UI pill when viewing only the pond */}
      <AnimatePresence>
        {uiHidden && (
          <motion.button
            data-no-ripple
            type="button"
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            onClick={() => setUiHidden(false)}
            title="Show Ambient UI (or press Esc)"
            className="apple-glass-bar fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-medium text-[#15201D] hover:bg-white transition-colors cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5 text-[#1F6E5C]" aria-hidden="true" />
            <span>Show UI</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};
