import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Cpu,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Lightbulb,
  Link2,
  Loader2,
  Mail,
  MessageSquare,
  Network,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AiProviderStatus,
  CommitTriagePayload,
  GraphData,
  GraphNode,
  GraphRelationship,
  PersonalCapturePayload,
  PersonalProjectSummary,
  ProactiveNudge,
  TriageProposal,
} from '../data/mockGraphService';

interface MyWeekBriefProps {
  graph: GraphData;
  nudges: ProactiveNudge[];
  projects: PersonalProjectSummary[];
  aiStatus: AiProviderStatus | null;
  isLoading: boolean;
  isBusy: boolean;
  isTriaging: boolean;
  onCapture: (payload: PersonalCapturePayload) => Promise<void>;
  onTriage: (
    payload: Pick<PersonalCapturePayload, 'text' | 'file'>
  ) => Promise<TriageProposal | null>;
  onCommitTriage: (payload: CommitTriagePayload) => Promise<boolean>;
  onRevealVaultFile: (vaultPath: string) => Promise<void>;
  onAskAiAboutItem: (prompt: string) => void;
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
    updates: { title?: string; content?: string; status?: string; location?: string; startsAt?: string }
  ) => Promise<void>;
  onDeleteItem: (nodeId: string) => Promise<void>;
  onLinkItems: (sourceId: string, targetId: string) => Promise<void>;
  onUnlinkItems: (relId: string) => Promise<void>;
  onResolveRisk: (nudge: ProactiveNudge) => Promise<void>;
  onOpenInGraph: (nodeId: string, nudgeId?: string) => void;
  onClearPersonal: () => Promise<void>;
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
]);

function isTextReadableFile(file: File): boolean {
  if (file.type.startsWith('text/') || file.type === 'message/rfc822') return true;
  const dot = file.name.lastIndexOf('.');
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(file.name.slice(dot).toLowerCase());
}

const MAX_VAULT_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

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

const CREATE_NEW_PROJECT_SENTINEL = '__create_new_project__';

function formatDayHeading(iso?: string): string {
  if (!iso) return 'Scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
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

export const MyWeekBrief: React.FC<MyWeekBriefProps> = ({
  graph,
  nudges,
  projects,
  aiStatus,
  isLoading,
  isBusy,
  isTriaging,
  onCapture,
  onTriage,
  onCommitTriage,
  onRevealVaultFile,
  onAskAiAboutItem,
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
  onOpenInGraph,
  onClearPersonal,
}) => {
  const [draftText, setDraftText] = useState('');
  const [attachedFile, setAttachedFile] = useState<
    NonNullable<PersonalCapturePayload['file']> | null
  >(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const windowDragDepthRef = useRef(0);

  // Smart Organize (AI Triage Proposal) state
  const [triageProposal, setTriageProposal] = useState<TriageProposal | null>(null);
  const [triageTitle, setTriageTitle] = useState('');
  const [triageFolder, setTriageFolder] = useState('Inbox');
  const [triageProjectChoice, setTriageProjectChoice] = useState('');
  const [triageNewProjectName, setTriageNewProjectName] = useState('');
  const [triageEventId, setTriageEventId] = useState('');
  const [triageSelectedTasks, setTriageSelectedTasks] = useState<Record<number, boolean>>({});

  const [showPeoplePanel, setShowPeoplePanel] = useState(false);
  const [showFolderPanel, setShowFolderPanel] = useState(false);
  const [folderPathInput, setFolderPathInput] = useState('~/Desktop');
  const [folderProjectId, setFolderProjectId] = useState('');

  const [showAddMeeting, setShowAddMeeting] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingStartsAt, setMeetingStartsAt] = useState(defaultTomorrowLocalInput);
  const [meetingLocation, setMeetingLocation] = useState('');
  const [meetingProjectId, setMeetingProjectId] = useState('');

  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [personInputs, setPersonInputs] = useState<
    Record<string, { name: string; email: string }>
  >({});

  // Detail / Edit Modal for any captured item or meeting
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const totalWatchedPeople = useMemo(
    () => projects.reduce((sum, p) => sum + p.watchedPeople.length, 0),
    [projects]
  );

  const capturedItems = useMemo(() => {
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

  const nodesById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes]
  );

  const editingNode = editingNodeId ? nodesById.get(editingNodeId) ?? null : null;

  const openEditor = (node: GraphNode) => {
    setEditingNodeId(node.id);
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

  const getIncidentLinks = (nodeId: string): Array<{ rel: GraphRelationship; other: GraphNode }> => {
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

  const applyTriageProposal = (proposal: TriageProposal) => {
    setTriageProposal(proposal);
    setTriageTitle(proposal.title);
    setTriageFolder(proposal.suggestedFolder || 'Inbox');
    if (proposal.suggestedProjectId) {
      setTriageProjectChoice(proposal.suggestedProjectId);
      setTriageNewProjectName('');
    } else if (proposal.createNewProjectTitle) {
      setTriageProjectChoice(CREATE_NEW_PROJECT_SENTINEL);
      setTriageNewProjectName(proposal.createNewProjectTitle);
    } else {
      setTriageProjectChoice(selectedProjectId || '');
      setTriageNewProjectName('');
    }
    setTriageEventId(proposal.suggestedEventId || selectedEventId || '');
    const taskChecks: Record<number, boolean> = {};
    proposal.suggestedTasks.forEach((_, idx) => {
      taskChecks[idx] = true;
    });
    setTriageSelectedTasks(taskChecks);
  };

  const clearTriageState = () => {
    setTriageProposal(null);
    setTriageTitle('');
    setTriageFolder('Inbox');
    setTriageProjectChoice('');
    setTriageNewProjectName('');
    setTriageEventId('');
    setTriageSelectedTasks({});
  };

  const readFileIntoDraft = async (
    file: File,
    autoTriage = false
  ): Promise<NonNullable<PersonalCapturePayload['file']>> => {
    const [textContent, base64Content] = await Promise.all([
      isTextReadableFile(file)
        ? file.text().then((t) => t.slice(0, 120_000)).catch(() => undefined)
        : Promise.resolve(undefined),
      readFileAsBase64(file),
    ]);
    const nextFile: NonNullable<PersonalCapturePayload['file']> = {
      name: file.name,
      mimeType: file.type || undefined,
      size: file.size,
      lastModified: new Date(file.lastModified).toISOString(),
      textContent,
      base64Content,
    };
    setAttachedFile(nextFile);
    if (autoTriage) {
      const proposal = await onTriage({
        text: draftText.trim() || undefined,
        file: nextFile,
      });
      if (proposal) applyTriageProposal(proposal);
    }
    return nextFile;
  };

  const handleTriggerSmartOrganize = async () => {
    if ((!draftText.trim() && !attachedFile) || isBusy || isTriaging) return;
    const proposal = await onTriage({
      text: draftText.trim() || undefined,
      file: attachedFile ?? undefined,
    });
    if (proposal) applyTriageProposal(proposal);
  };

  const handleApproveTriage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!triageProposal || isBusy) return;
    const tasksToCreate = triageProposal.suggestedTasks.filter(
      (_, idx) => triageSelectedTasks[idx] !== false
    );
    const isCreatingProject =
      triageProjectChoice === CREATE_NEW_PROJECT_SENTINEL &&
      triageNewProjectName.trim().length > 0;
    const ok = await onCommitTriage({
      text: draftText.trim() || undefined,
      file: attachedFile ?? undefined,
      title: triageTitle.trim() || triageProposal.title,
      kind: triageProposal.kind,
      projectId:
        triageProjectChoice && triageProjectChoice !== CREATE_NEW_PROJECT_SENTINEL
          ? triageProjectChoice
          : undefined,
      createNewProjectTitle: isCreatingProject ? triageNewProjectName.trim() : undefined,
      eventId: triageEventId || undefined,
      vaultFolder: triageFolder.trim() || 'Inbox',
      tasksToCreate,
    });
    if (ok) {
      setDraftText('');
      setAttachedFile(null);
      setSelectedEventId('');
      clearTriageState();
    }
  };

  // Full-window drag-and-drop so files can be dropped anywhere onto the app
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const handleWindowDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      windowDragDepthRef.current += 1;
      setIsWindowDragging(true);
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
      }
    };

    const handleWindowDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      windowDragDepthRef.current = 0;
      setIsWindowDragging(false);
      setIsDraggingOver(false);
      const dropped = e.dataTransfer?.files?.[0];
      if (dropped) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void readFileIntoDraft(dropped, true);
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

  const handleDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    windowDragDepthRef.current = 0;
    setIsWindowDragging(false);
    setIsDraggingOver(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) {
      await readFileIntoDraft(dropped, true);
    }
  };

  const handleCaptureSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if ((!draftText.trim() && !attachedFile) || isBusy) return;
    await onCapture({
      text: draftText.trim() || undefined,
      file: attachedFile ?? undefined,
      projectId: selectedProjectId || undefined,
      eventId: selectedEventId || undefined,
    });
    setDraftText('');
    setAttachedFile(null);
    setSelectedEventId('');
    clearTriageState();
  };

  const handleCreateProjectSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newProjectTitle.trim() || isBusy) return;
    await onCreateProject(newProjectTitle.trim());
    setNewProjectTitle('');
  };

  const handleAddPersonSubmit = async (projectId: string, event: React.FormEvent) => {
    event.preventDefault();
    const draft = personInputs[projectId] ?? { name: '', email: '' };
    if ((!draft.name.trim() && !draft.email.trim()) || isBusy) return;
    await onAddWatchedPerson({
      name: draft.name.trim(),
      email: draft.email.trim() || undefined,
      projectId,
    });
    setPersonInputs((prev) => ({
      ...prev,
      [projectId]: { name: '', email: '' },
    }));
  };

  const handleCreateMeetingSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!meetingTitle.trim() || !meetingStartsAt || isBusy) return;
    await onCreateMeeting({
      title: meetingTitle.trim(),
      startsAt: meetingStartsAt,
      location: meetingLocation.trim() || undefined,
      projectId: meetingProjectId || undefined,
    });
    setMeetingTitle('');
    setMeetingLocation('');
    setMeetingProjectId('');
    setShowAddMeeting(false);
  };

  const handleScanFolderSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!folderPathInput.trim() || isBusy) return;
    await onScanFolder(folderPathInput.trim(), folderProjectId || undefined);
    setShowFolderPanel(false);
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingNode || isBusy) return;
    await onUpdateItem(editingNode.id, {
      title: editTitle.trim() || editingNode.title,
      content: editContent,
    });
    setEditingNodeId(null);
  };

  return (
    <div className="mx-auto w-full max-w-[920px] space-y-5 pb-12">
      {/* Full-Window Drag-and-Drop Overlay */}
      <AnimatePresence>
        {isWindowDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#141518]/35 p-6 backdrop-blur-[3px]"
          >
            <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/80 bg-[#141518]/92 px-10 py-8 text-center text-white ambient-popover-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
                <Upload className="h-6 w-6 text-emerald-300" aria-hidden="true" />
              </div>
              <div className="font-display text-lg font-bold tracking-[-0.02em]">
                Drop file to organize with Ambient
              </div>
              <p className="max-w-sm text-xs text-white/75 leading-relaxed">
                Ambient will analyze the file, propose a folder inside{' '}
                <code className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[11px] text-white">
                  ~/AmbientVault/
                </code>
                , and link it to your project & meetings in Relate.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 1. Universal Capture Box — Drop files anywhere, paste Outlook emails, or type thoughts */}
      <section
        aria-label="Add anything to your week"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => void handleDrop(e)}
        className={`rounded-2xl border bg-white p-4 transition-all ambient-card-shadow ${
          isDraggingOver
            ? 'border-[#141518] ring-2 ring-[#141518]/15 bg-[#FCFBF8]'
            : 'border-black/[0.08]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-base font-bold tracking-[-0.02em] text-[#141518]">
                My Week
              </h1>
              {aiStatus?.ollamaReachable ? (
                <span
                  title={`Local Ollama AI active (${aiStatus.model ?? 'qwen3.5:4b'}) · Vault: ${aiStatus.vaultRoot}`}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-700/20 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-800"
                >
                  <Cpu className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                  <span>Ollama · {aiStatus.model ?? 'qwen3.5:4b'}</span>
                </span>
              ) : (
                <span
                  title="Local Relate graph triage active · Start Ollama with qwen3.5:4b for local LLM triage & active tool calling"
                  className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[10px] text-[#6F727A]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>Local Relate Engine</span>
                </span>
              )}
            </div>
            <p className="text-xs text-[#6F727A]">
              Drop files anywhere to file into{' '}
              <code className="font-mono text-[11px]">~/AmbientVault/</code> · private graph in{' '}
              <code className="font-mono text-[11px]">./data/personal.rl</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onSyncCalendar()}
              className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.1] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#141518] hover:border-black/25 hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Calendar className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              <span>Sync Mac Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPeoplePanel(false);
                setShowFolderPanel((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                showFolderPanel
                  ? 'border-[#141518] bg-[#141518] text-white'
                  : 'border-black/[0.1] bg-[#FAF9F6] text-[#141518] hover:border-black/25 hover:bg-white'
              }`}
            >
              <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Scan Folder</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowFolderPanel(false);
                setShowPeoplePanel((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                showPeoplePanel
                  ? 'border-[#141518] bg-[#141518] text-white'
                  : 'border-black/[0.1] bg-[#FAF9F6] text-[#141518] hover:border-black/25 hover:bg-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Projects & People</span>
              {(projects.length > 0 || totalWatchedPeople > 0) && (
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    showPeoplePanel
                      ? 'bg-white/20 text-white'
                      : 'bg-[#ECEAE4] text-[#4B4E57]'
                  }`}
                >
                  {totalWatchedPeople}
                </span>
              )}
            </button>

            {totalWatchedPeople > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSyncMail()}
                title="Sync Apple Mail messages from your watched project people (local)"
                className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#555861] hover:border-black/25 hover:text-[#141518] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Sync Mail</span>
              </button>
            )}
          </div>
        </div>

        <form onSubmit={(e) => void handleCaptureSubmit(e)} className="space-y-2.5">
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleCaptureSubmit();
              }
            }}
            rows={3}
            disabled={isBusy}
            placeholder="Drop a file (.eml, .md, .txt, .ics, .pptx, .pdf), paste an Outlook email, or jot a thought, idea, or task for your week…"
            className="w-full resize-y rounded-xl border border-black/[0.08] bg-[#FAF9F6] px-3.5 py-2.5 text-sm leading-relaxed text-[#141518] placeholder:text-[#8E919A] focus:border-[#141518]/35 focus:bg-white focus:outline-none"
          />

          {attachedFile && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-700/15 bg-sky-50/70 px-3 py-2 text-xs text-sky-900">
              <div className="inline-flex items-center gap-2 min-w-0">
                <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{attachedFile.name}</span>
                {attachedFile.size !== undefined && (
                  <span className="font-mono text-[10px] text-sky-700">
                    ({Math.max(1, Math.round(attachedFile.size / 1024))} KB)
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                aria-label="Remove attached file"
                className="rounded p-0.5 text-sky-700 hover:bg-sky-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) void readFileIntoDraft(picked, true);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.09] bg-[#FAF9F6] px-3 py-1 text-xs font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] transition-colors cursor-pointer"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Attach file</span>
              </button>

              {projects.length > 0 && (
                <select
                  aria-label="Optional project link"
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="rounded-full border border-black/[0.09] bg-[#FAF9F6] px-2.5 py-1 text-xs text-[#4B4E57] focus:border-[#141518] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Auto-link project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      Project: {p.title}
                    </option>
                  ))}
                </select>
              )}

              {events.length > 0 && (
                <select
                  aria-label="Optional meeting link"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="max-w-[200px] truncate rounded-full border border-black/[0.09] bg-[#FAF9F6] px-2.5 py-1 text-xs text-[#4B4E57] focus:border-[#141518] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Auto-link meeting</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isBusy || isTriaging || (!draftText.trim() && !attachedFile)}
                onClick={() => void handleTriggerSmartOrganize()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#141518]/20 bg-[#FAF9F6] px-3.5 py-1.5 text-xs font-medium text-[#141518] hover:border-[#141518] hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                {isTriaging ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                )}
                <span>{isTriaging ? 'Analyzing…' : 'Smart Organize'}</span>
              </button>

              <button
                type="submit"
                disabled={isBusy || isTriaging || (!draftText.trim() && !attachedFile)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quick Add</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* 1b. AI Smart Organize / Triage Proposal Card */}
      <AnimatePresence initial={false}>
        {(isTriaging || triageProposal) && (
          <motion.section
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            aria-label="Smart Organize proposal"
            className="rounded-2xl border border-emerald-800/20 bg-white p-4 ambient-card-shadow"
          >
            {isTriaging && !triageProposal ? (
              <div className="flex items-center gap-3 py-1 text-xs text-[#4B4E57]">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-700 shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-[#141518]">
                    {aiStatus?.ollamaReachable
                      ? `Analyzing with ${aiStatus.model ?? 'qwen3.5:4b'}…`
                      : 'Analyzing against your Relate graph…'}
                  </div>
                  <div className="text-[11px] text-[#6F727A]">
                    Picking a vault folder, matching projects & meetings, and checking for action items.
                  </div>
                </div>
              </div>
            ) : (
              triageProposal && (
                <form onSubmit={(e) => void handleApproveTriage(e)} className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-700/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                          <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>
                            {triageProposal.provider === 'ollama'
                              ? `Ollama · ${triageProposal.model ?? 'qwen3.5:4b'}`
                              : 'Local Relate Triage'}
                          </span>
                        </span>
                        <span className="rounded-full bg-[#F5F4F0] px-2 py-0.5 font-mono text-[10px] uppercase text-[#555861]">
                          {triageProposal.kind}
                        </span>
                        {attachedFile && (
                          <span className="truncate max-w-[240px] rounded-full bg-sky-50 border border-sky-700/15 px-2 py-0.5 font-mono text-[10px] text-sky-800">
                            {attachedFile.name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#4B4E57] leading-relaxed">
                        {triageProposal.reasoning}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={clearTriageState}
                      aria-label="Cancel smart organize"
                      className="rounded-lg p-1 text-[#767982] hover:bg-[#F5F4F0] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="block space-y-1 text-[11px] font-medium text-[#555861]">
                      Title in My Week
                      <input
                        type="text"
                        required
                        value={triageTitle}
                        onChange={(e) => setTriageTitle(e.target.value)}
                        className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1 text-[11px] font-medium text-[#555861]">
                      Save copy into folder (<code className="font-mono text-[10px]">~/AmbientVault/</code>)
                      <input
                        type="text"
                        value={triageFolder}
                        onChange={(e) => setTriageFolder(e.target.value)}
                        placeholder="Projects/MyProject or Inbox"
                        className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="block space-y-1 text-[11px] font-medium text-[#555861]">
                      Link to Project
                      <select
                        value={triageProjectChoice}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTriageProjectChoice(val);
                          const matchedProj = projects.find((p) => p.id === val);
                          if (matchedProj) {
                            const safeFolder = matchedProj.title.replace(/[^\w\s-]/g, '').trim();
                            if (safeFolder) setTriageFolder(`Projects/${safeFolder}`);
                          }
                        }}
                        className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                      >
                        <option value="">No project (keep in Inbox / Notes)</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            Project: {p.title}
                          </option>
                        ))}
                        <option value={CREATE_NEW_PROJECT_SENTINEL}>
                          + Create new project…
                        </option>
                      </select>
                    </label>

                    <label className="block space-y-1 text-[11px] font-medium text-[#555861]">
                      Link to Upcoming Meeting
                      <select
                        value={triageEventId}
                        onChange={(e) => setTriageEventId(e.target.value)}
                        className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                      >
                        <option value="">No meeting link</option>
                        {events.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {triageProjectChoice === CREATE_NEW_PROJECT_SENTINEL && (
                    <label className="block space-y-1 text-[11px] font-medium text-[#555861]">
                      New project name
                      <input
                        type="text"
                        required
                        value={triageNewProjectName}
                        onChange={(e) => {
                          setTriageNewProjectName(e.target.value);
                          const safeFolder = e.target.value.replace(/[^\w\s-]/g, '').trim();
                          if (safeFolder) setTriageFolder(`Projects/${safeFolder}`);
                        }}
                        placeholder="e.g., Monday Client Pitch"
                        className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                      />
                    </label>
                  )}

                  {triageProposal.suggestedTasks.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-black/[0.06] bg-[#FAF9F6] p-3">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6F727A]">
                        Suggested Follow-up Tasks
                      </div>
                      <div className="space-y-1.5">
                        {triageProposal.suggestedTasks.map((taskText, idx) => (
                          <label
                            key={idx}
                            className="flex items-start gap-2 text-xs text-[#141518] cursor-pointer"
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
                              className="mt-0.5 rounded border-black/25 accent-[#141518]"
                            />
                            <span>{taskText}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.06]">
                    <button
                      type="button"
                      onClick={() => {
                        const snippet = attachedFile
                          ? `file "${attachedFile.name}"`
                          : `"${triageTitle || triageProposal.title}"`;
                        onAskAiAboutItem(
                          `Help me decide where to organize ${snippet} and what tasks I should create for my week.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Discuss with AI</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={clearTriageState}
                        className="rounded-full px-3 py-1.5 text-xs font-medium text-[#6F727A] hover:bg-[#F5F4F0] hover:text-[#141518] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-900 disabled:opacity-40 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Approve & File</span>
                      </button>
                    </div>
                  </div>
                </form>
              )
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* 2a. Collapsible Scan Local Folder Panel */}
      <AnimatePresence initial={false}>
        {showFolderPanel && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl border border-black/[0.08] bg-white p-4 space-y-3 ambient-card-shadow">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-[#141518]">
                    Scan a Local Folder into My Week
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6F727A]">
                    Imports <code className="font-mono text-[11px]">.md</code>, <code className="font-mono text-[11px]">.txt</code>, <code className="font-mono text-[11px]">.ics</code>, <code className="font-mono text-[11px]">.eml</code>, <code className="font-mono text-[11px]">.pdf</code>, <code className="font-mono text-[11px]">.pptx</code>, and <code className="font-mono text-[11px]">.docx</code> files directly into your private graph.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFolderPanel(false)}
                  className="rounded-lg p-1.5 text-[#767982] hover:bg-[#F5F4F0] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(e) => void handleScanFolderSubmit(e)} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={folderPathInput}
                  onChange={(e) => setFolderPathInput(e.target.value)}
                  placeholder="~/Documents/MyProject"
                  className="min-w-[220px] flex-1 rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                />
                {projects.length > 0 && (
                  <select
                    value={folderProjectId}
                    onChange={(e) => setFolderProjectId(e.target.value)}
                    className="rounded-xl border border-black/12 bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#4B4E57] focus:border-[#141518] focus:bg-white focus:outline-none"
                  >
                    <option value="">Auto-link project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        Link to: {p.title}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="submit"
                  disabled={isBusy || !folderPathInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                >
                  <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Scan into My Week</span>
                </button>
              </form>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 2b. Collapsible Projects & Watched People Panel (Person -[:WORKS_ON]-> Project) */}
      <AnimatePresence initial={false}>
        {showPeoplePanel && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl border border-black/[0.08] bg-white p-4 space-y-4 ambient-card-shadow">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-sm font-bold text-[#141518]">
                    Projects & Watched People
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6F727A]">
                    Add people to a project (<code className="font-mono text-[11px]">Person -[:WORKS_ON]-&gt; Project</code>). Any Outlook email or note from them automatically routes to that project and its meetings—even without mentioning the project name.
                  </p>
                </div>
                {graph.nodes.length > 0 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (window.confirm('Clear all items from your private ./data/personal.rl workspace?')) {
                        void onClearPersonal();
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#8E919A] hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Clear My Week</span>
                  </button>
                )}
              </div>

              <form onSubmit={(e) => void handleCreateProjectSubmit(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newProjectTitle}
                  onChange={(e) => setNewProjectTitle(e.target.value)}
                  placeholder="New project name (e.g., Monday Client Pitch, Thesis)…"
                  className="flex-1 rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isBusy || !newProjectTitle.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Project</span>
                </button>
              </form>

              {projects.length === 0 ? (
                <p className="rounded-xl border border-dashed border-black/12 bg-[#FAF9F6] p-3 text-center text-xs text-[#767982]">
                  No projects yet. Create one above, then add people whose emails should automatically link to it.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {projects.map((proj) => {
                    const pDraft = personInputs[proj.id] ?? { name: '', email: '' };
                    return (
                      <div
                        key={proj.id}
                        className="rounded-xl border border-black/[0.08] bg-[#FAF9F6] p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-xs font-bold text-[#141518]">
                            {proj.title}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenInGraph(proj.id)}
                              className="inline-flex items-center gap-1 font-mono text-[10px] text-[#6F727A] hover:text-[#141518] cursor-pointer"
                            >
                              <Network className="h-3 w-3" aria-hidden="true" />
                              <span>Graph</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onDeleteItem(proj.id)}
                              title={`Delete project ${proj.title}`}
                              aria-label={`Delete project ${proj.title}`}
                              className="rounded p-0.5 text-[#8E919A] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {proj.watchedPeople.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {proj.watchedPeople.map((person) => (
                              <span
                                key={person.id}
                                className="inline-flex items-center gap-1 rounded-full border border-violet-700/15 bg-violet-50 pl-2.5 pr-1.5 py-0.5 text-[11px] font-medium text-violet-900"
                              >
                                <span>{person.name}</span>
                                {person.email && (
                                  <span className="font-mono text-[10px] text-violet-700/80">
                                    ({person.email})
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void onDeleteItem(person.id)}
                                  aria-label={`Remove ${person.name}`}
                                  className="ml-0.5 rounded-full p-0.5 text-violet-600/70 hover:bg-violet-200/70 hover:text-violet-950 cursor-pointer"
                                >
                                  <X className="h-2.5 w-2.5" aria-hidden="true" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => void handleAddPersonSubmit(proj.id, e)}
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={pDraft.name}
                            onChange={(e) =>
                              setPersonInputs((prev) => ({
                                ...prev,
                                [proj.id]: { ...pDraft, name: e.target.value },
                              }))
                            }
                            placeholder="Person name"
                            className="w-28 flex-1 rounded-lg border border-black/10 bg-white px-2 py-1 text-[11px] text-[#141518] focus:border-[#141518] focus:outline-none"
                          />
                          <input
                            type="email"
                            value={pDraft.email}
                            onChange={(e) =>
                              setPersonInputs((prev) => ({
                                ...prev,
                                [proj.id]: { ...pDraft, email: e.target.value },
                              }))
                            }
                            placeholder="email@domain.com (optional)"
                            className="w-36 flex-1 rounded-lg border border-black/10 bg-white px-2 py-1 text-[11px] text-[#141518] focus:border-[#141518] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isBusy || (!pDraft.name.trim() && !pDraft.email.trim())}
                            aria-label={`Add person to ${proj.title}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#141518] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                          >
                            <UserPlus className="h-3 w-3" aria-hidden="true" />
                            <span>Add</span>
                          </button>
                        </form>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {isLoading ? (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 space-y-3 animate-pulse">
          <div className="h-4 w-40 rounded bg-[#ECEAE4]" />
          <div className="h-16 w-full rounded-xl bg-[#FAF9F6]" />
        </div>
      ) : (
        <>
          {/* 3. Needs Attention (Live Relate Cypher Matches) */}
          {nudges.length > 0 && (
            <section aria-label="Needs attention" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
                  Connected & Needs Attention ({nudges.length})
                </h2>
              </div>
              <div className="space-y-2">
                {nudges.map((nudge) => {
                  const primaryNode = nodesById.get(nudge.primaryNodeId);
                  return (
                    <div
                      key={nudge.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-black/[0.08] bg-white p-3.5 ambient-card-shadow"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onResolveRisk(nudge)}
                          title={nudge.resolutionAction?.label ?? 'Mark done'}
                          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black/20 text-transparent hover:border-emerald-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors cursor-pointer"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <div
                          className={`min-w-0 ${primaryNode ? 'cursor-pointer' : ''}`}
                          onClick={() => primaryNode && openEditor(primaryNode)}
                        >
                          <div className="text-sm font-semibold text-[#141518] leading-snug hover:underline">
                            {nudge.title}
                          </div>
                          <p className="mt-0.5 text-xs text-[#555861] leading-relaxed">
                            {nudge.suggestion}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenInGraph(nudge.primaryNodeId, nudge.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] shrink-0 cursor-pointer"
                      >
                        <Network className="h-3 w-3" aria-hidden="true" />
                        <span>See why</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Upcoming Meetings (Chronological Calm Cards + Quick Add Meeting) */}
          <section aria-label="Upcoming meetings" className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
                Upcoming Meetings ({events.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowAddMeeting((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] cursor-pointer"
              >
                <CalendarPlus className="h-3 w-3" aria-hidden="true" />
                <span>{showAddMeeting ? 'Cancel' : 'Add meeting'}</span>
              </button>
            </div>

            <AnimatePresence initial={false}>
              {showAddMeeting && (
                <motion.form
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  onSubmit={(e) => void handleCreateMeetingSubmit(e)}
                  className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white p-4 space-y-3 ambient-card-shadow"
                >
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={meetingTitle}
                      onChange={(e) => setMeetingTitle(e.target.value)}
                      placeholder="Meeting title (e.g., Monday Project Sync)"
                      className="rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                    />
                    <input
                      type="datetime-local"
                      required
                      value={meetingStartsAt}
                      onChange={(e) => setMeetingStartsAt(e.target.value)}
                      className="rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={meetingLocation}
                      onChange={(e) => setMeetingLocation(e.target.value)}
                      placeholder="Location or Teams/Zoom link (optional)"
                      className="min-w-[180px] flex-1 rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                    />
                    {projects.length > 0 && (
                      <select
                        value={meetingProjectId}
                        onChange={(e) => setMeetingProjectId(e.target.value)}
                        className="rounded-xl border border-black/12 bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#4B4E57]"
                      >
                        <option value="">No project link</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            Project: {p.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="submit"
                      disabled={isBusy || !meetingTitle.trim()}
                      className="rounded-full bg-[#141518] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                    >
                      Save Meeting
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            {events.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-black/12 bg-white/80 p-6 text-center">
                <Calendar className="mx-auto h-5 w-5 text-amber-600/80" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-[#141518]">
                  No upcoming meetings loaded yet
                </p>
                <p className="mt-1 text-xs text-[#6F727A]">
                  Click <strong>Sync Mac Calendar</strong> above, drag an <code className="font-mono">.ics</code> export into the capture box, or click <strong>Add meeting</strong>.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {events.map((ev) => {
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
                      className="rounded-2xl border border-black/[0.08] bg-white p-4 ambient-card-shadow"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-mono text-[10.5px] font-medium text-[#767982]">
                            <span className="text-amber-700 font-semibold">
                              {formatDayHeading(startsAt)}
                            </span>
                            {startsAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatTimeShort(startsAt)}</span>
                              </>
                            )}
                            {typeof ev.properties.location === 'string' &&
                              ev.properties.location.trim() && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[200px]">
                                    {ev.properties.location}
                                  </span>
                                </>
                              )}
                          </div>
                          <h3 className="mt-0.5 font-display text-[15px] font-bold text-[#141518]">
                            {ev.title}
                          </h3>
                          {attendees.length > 0 && (
                            <p className="mt-0.5 text-xs text-[#6F727A]">
                              With {attendees.map((p) => p.title).join(', ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEventId(ev.id);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="rounded-full border border-black/[0.08] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] cursor-pointer"
                          >
                            + Add note
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInGraph(ev.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#4B4E57] hover:border-black/25 hover:text-[#141518] cursor-pointer"
                          >
                            <Network className="h-3 w-3" aria-hidden="true" />
                            <span>Graph</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onDeleteItem(ev.id)}
                            title="Delete meeting"
                            aria-label={`Delete ${ev.title}`}
                            className="rounded-full p-1 text-[#8E919A] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {linkedWork.length > 0 && (
                        <div className="mt-3 space-y-1.5 border-t border-black/[0.06] pt-2.5">
                          {linkedWork.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => openEditor(item)}
                              className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#FAF9F6] px-3 py-1.5 text-left text-xs hover:bg-[#F1EFE9] transition-colors cursor-pointer"
                            >
                              <span className="truncate font-medium text-[#141518]">
                                {item.title}
                              </span>
                              <span className="font-mono text-[10px] text-[#767982] shrink-0">
                                {String(item.properties.kind ?? item.label)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 5. Captured Notes, Emails, Ideas & Files (Click any card to read/edit/link/delete) */}
          {capturedItems.length > 0 && (
            <section aria-label="Notes, emails, ideas and files" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
                  Your Notes, Emails, Ideas & Files ({capturedItems.length})
                </h2>
                <span className="font-mono text-[10px] text-[#8E919A]">
                  Click any card to read, edit, or link
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {capturedItems.map((item) => {
                  const kind = String(item.properties.kind ?? (item.label === 'Task' ? 'task' : 'note'));
                  const neighbors = getConnectedNodes(item.id);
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
                      onClick={() => openEditor(item)}
                      className="group flex flex-col justify-between gap-2 rounded-2xl border border-black/[0.08] bg-white p-3.5 hover:border-black/20 transition-all cursor-pointer ambient-card-shadow"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F4F0] px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-[#555861]">
                            <Icon className="h-3 w-3" aria-hidden="true" />
                            {kind}
                          </span>
                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => openEditor(item)}
                              title="Read & edit"
                              className="rounded p-1 text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenInGraph(item.id)}
                              title="Show in Graph"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] cursor-pointer"
                            >
                              <Network className="h-3 w-3" aria-hidden="true" />
                              <span>Graph</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onDeleteItem(item.id)}
                              title="Delete item"
                              aria-label={`Delete ${item.title}`}
                              className="rounded p-1 text-[#8E919A] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <h3 className="mt-1.5 text-xs font-semibold text-[#141518] leading-snug">
                          {item.title}
                        </h3>
                        {typeof item.properties.content === 'string' &&
                          item.properties.content !== item.title && (
                            <p className="mt-1 line-clamp-2 text-[11.5px] text-[#6F727A] leading-relaxed">
                              {item.properties.content}
                            </p>
                          )}
                        {typeof item.properties.vaultPath === 'string' && (
                          <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() =>
                                void onRevealVaultFile(String(item.properties.vaultPath))
                              }
                              title={`Reveal in Finder: ${String(item.properties.vaultPath)}`}
                              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-700/15 bg-emerald-50/70 px-2 py-0.5 font-mono text-[10px] text-emerald-900 hover:bg-emerald-100/80 transition-colors cursor-pointer"
                            >
                              <FolderOpen className="h-3 w-3 shrink-0 text-emerald-700" aria-hidden="true" />
                              <span className="truncate">
                                ~/AmbientVault/
                                {String(item.properties.vaultRelativePath ?? item.title)}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>

                      {neighbors.length > 0 && (
                        <div
                          className="flex flex-wrap gap-1 pt-1 border-t border-black/[0.05]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {neighbors.slice(0, 4).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => onOpenInGraph(n.id)}
                              className="rounded-full bg-[#FAF9F6] border border-black/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#4B4E57] hover:border-black/20 cursor-pointer"
                            >
                              {n.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* 6. Item Reader / Editor / Manual Link Modal */}
      <AnimatePresence>
        {editingNode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !isBusy) setEditingNodeId(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#141518]/30 p-4 backdrop-blur-[2px]"
          >
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-label="Edit item"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-xl max-h-[86vh] flex flex-col overflow-hidden rounded-2xl border border-black/[0.1] bg-white ambient-popover-shadow"
            >
              <div className="flex items-center justify-between gap-3 border-b border-black/[0.07] px-5 py-3.5">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
                    {String(editingNode.properties.kind ?? editingNode.label)} · {String(editingNode.properties.sourceFile ?? 'My Week')}
                  </span>
                  <h2 className="truncate font-display text-sm font-bold text-[#141518]">
                    {editingNode.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingNodeId(null)}
                  className="rounded-lg p-1.5 text-[#767982] hover:bg-[#F5F4F0] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form
                onSubmit={(e) => void handleSaveEdit(e)}
                className="flex-1 overflow-y-auto ambient-scroll p-5 space-y-4"
              >
                <label className="block space-y-1 text-xs font-medium text-[#4B4E57]">
                  Title
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-2 text-sm text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                  />
                </label>

                {typeof editingNode.properties.vaultPath === 'string' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-700/15 bg-emerald-50/60 px-3 py-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-emerald-800">
                        Organized in Local Vault
                      </div>
                      <div className="truncate font-mono text-[11px] text-emerald-950">
                        ~/AmbientVault/
                        {String(editingNode.properties.vaultRelativePath ?? editingNode.title)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void onRevealVaultFile(String(editingNode.properties.vaultPath))
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-700/20 bg-white px-3 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100/60 cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reveal in Finder</span>
                    </button>
                  </div>
                )}

                <label className="block space-y-1 text-xs font-medium text-[#4B4E57]">
                  Full content / notes
                  <textarea
                    rows={6}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    placeholder="Add details, pasted email body, or follow-up notes…"
                    className="w-full resize-y rounded-xl border border-black/12 bg-[#FAF9F6] px-3 py-2 text-xs leading-relaxed text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                  />
                </label>

                {/* Manual Connections Section */}
                <div className="space-y-2 rounded-xl border border-black/[0.07] bg-[#FAF9F6] p-3">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.11em] text-[#767982]">
                    Connected in Relate
                  </div>
                  {getIncidentLinks(editingNode.id).length === 0 ? (
                    <p className="text-xs text-[#767982]">
                      Not linked to any meeting or project yet.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {getIncidentLinks(editingNode.id).map(({ rel, other }) => (
                        <span
                          key={rel.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white pl-2.5 pr-1.5 py-0.5 text-[11px] text-[#141518]"
                        >
                          <span className="font-mono text-[9.5px] text-[#767982]">
                            {rel.type}
                          </span>
                          <span className="font-medium">{other.title}</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onUnlinkItems(rel.id)}
                            title="Remove connection"
                            className="rounded-full p-0.5 text-[#8E919A] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          >
                            <Unlink className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 pt-1">
                    <select
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      className="flex-1 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs text-[#141518]"
                    >
                      <option value="">Link to a meeting, project, or person…</option>
                      {graph.nodes
                        .filter((n) => n.id !== editingNode.id)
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
                        void onLinkItems(editingNode.id, linkTargetId).then(() =>
                          setLinkTargetId('')
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141518] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                    >
                      <Link2 className="h-3 w-3" aria-hidden="true" />
                      <span>Link</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.06]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        void onDeleteItem(editingNode.id).then(() =>
                          setEditingNodeId(null)
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = editingNode.id;
                        setEditingNodeId(null);
                        onOpenInGraph(targetId);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#4B4E57] hover:text-[#141518] cursor-pointer"
                    >
                      <Network className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Show in Graph</span>
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#141518] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#282A30] disabled:opacity-40 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Changes</span>
                  </button>
                </div>
              </form>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
