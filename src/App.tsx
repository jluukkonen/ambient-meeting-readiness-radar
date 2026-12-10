/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Info, X } from 'lucide-react';
import {
  getScenarios,
  getScenarioDefinition,
  setActiveScenarioId,
  getNudges,
  getGraphData,
  getGraphNeighborhood,
  ingestAmbientSignal,
  resetAmbientDemoGraph,
  resolveAmbientRisk,
  scanLocalWorkspace,
  queryContext,
  getPersonalState,
  capturePersonalItem,
  syncPersonalCalendar,
  syncPersonalMail,
  createPersonalProject,
  addWatchedPerson,
  resolvePersonalRisk,
  clearPersonalWorkspace,
  updatePersonalItem,
  deletePersonalItem,
  linkPersonalItems,
  unlinkPersonalItems,
  addPersonalMeeting,
  scanPersonalFolder,
  getPersonalAiStatus,
  triagePersonalItem,
  commitPersonalTriage,
  runPersonalAgent,
  revealPersonalVaultFile,
  openPersonalVaultFile,
  movePersonalItemToProject,
  ScenarioId,
  ProactiveNudge,
  GraphNeighborhood,
  GraphData,
  AmbientSignalInput,
  AmbientScanResult,
  PersonalCapturePayload,
  PersonalProjectSummary,
  AiProviderStatus,
  TriageProposal,
  CommitTriagePayload,
} from './data/mockGraphService';
import { TopBar } from './components/TopBar';
import { NudgeFeed } from './components/NudgeFeed';
import { ContextGraphPanel } from './components/ContextGraphPanel';
import { AskAmbientPanel, ChatTurn } from './components/AskAmbientPanel';
import { ApplePersonalShell } from './components/ApplePersonalShell';
import {
  pondAudio,
  PondPhase,
  PondRippleEvent,
} from './lib/pondPhaseEngine';

interface ToastState {
  id: number;
  message: string;
  tone: 'neutral' | 'success' | 'error';
}

export default function App() {
  const scenarios = getScenarios();
  const [workspaceMode, setWorkspaceMode] = useState<'personal' | 'demo'>(() => {
    if (typeof window === 'undefined') return 'demo';
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'demo') return 'demo';
    if (params.get('mode') === 'personal') return 'personal';
    const savedMode = window.localStorage.getItem('ambient:workspaceMode');
    return savedMode === 'personal' ? 'personal' : 'demo';
  });
  const [personalView, setPersonalView] = useState<'brief' | 'graph'>('brief');
  const [personalGraph, setPersonalGraph] = useState<GraphData>({
    nodes: [],
    relationships: [],
  });
  const [personalNudges, setPersonalNudges] = useState<ProactiveNudge[]>([]);
  const [personalProjects, setPersonalProjects] = useState<PersonalProjectSummary[]>([]);
  const [personalAiStatus, setPersonalAiStatus] = useState<AiProviderStatus | null>(null);
  const [isPersonalLoading, setIsPersonalLoading] = useState(false);
  const [isPersonalBusy, setIsPersonalBusy] = useState(false);
  const [isPersonalTriaging, setIsPersonalTriaging] = useState(false);
  const [personalSelectedNodeId, setPersonalSelectedNodeId] = useState<string>('');
  const [personalSelectedNudgeId, setPersonalSelectedNudgeId] = useState<string | null>(null);
  const [personalNeighborhood, setPersonalNeighborhood] = useState<GraphNeighborhood | null>(null);
  const [personalInspectorOpen, setPersonalInspectorOpen] = useState(false);

  // Coordinated Pond Phase Engine state
  const [pondPhase, setPondPhase] = useState<PondPhase>('idle');
  const [pondWhisper, setPondWhisper] = useState<string | null>(null);
  const [latestRipple, setLatestRipple] = useState<PondRippleEvent | null>(null);
  const [stillWater, setStillWater] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('ambient:stillWater') === 'true';
  });
  const [pondSoundEnabled, setPondSoundEnabled] = useState(false);
  const phaseResetTimerRef = useRef<number | null>(null);

  const triggerPondRipple = (
    nx: number,
    ny: number,
    strength: 'soft' | 'drop' | 'confirm' = 'soft',
    attractKoi = true
  ) => {
    setLatestRipple({ id: Date.now() + Math.random(), x: nx, y: ny, strength, attractKoi });
    pondAudio.playDroplet(strength);
  };

  const flashPondDone = (whisper: string) => {
    if (phaseResetTimerRef.current) {
      window.clearTimeout(phaseResetTimerRef.current);
    }
    setPondPhase('done');
    setPondWhisper(whisper);
    triggerPondRipple(0.5, 0.82, 'confirm', false);
    phaseResetTimerRef.current = window.setTimeout(() => {
      setPondPhase('idle');
      setPondWhisper(null);
    }, 2400);
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ambient:stillWater', String(stillWater));
    }
  }, [stillWater]);

  useEffect(() => {
    return () => {
      if (phaseResetTimerRef.current) window.clearTimeout(phaseResetTimerRef.current);
      pondAudio.setEnabled(false);
    };
  }, []);

  const [scenarioId, setScenarioId] = useState<ScenarioId>('presentation_prep');
  const activeScenario = getScenarioDefinition(scenarioId);

  const [graphData, setGraphData] = useState<GraphData>(() => ({
    nodes: activeScenario.nodes,
    relationships: activeScenario.relationships,
  }));
  const [nudges, setNudges] = useState<ProactiveNudge[]>([]);
  const [isLoadingScenario, setIsLoadingScenario] = useState(true);

  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('all');
  const [selectedNudgeId, setSelectedNudgeId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    activeScenario.nudges[0]?.primaryNodeId ?? activeScenario.nodes[0].id
  );
  const [neighborhood, setNeighborhood] = useState<GraphNeighborhood | null>(
    null
  );
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [isGraphMutating, setIsGraphMutating] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [resolvingNudgeId, setResolvingNudgeId] = useState<string | null>(null);
  const [recentlyResolvedIds, setRecentlyResolvedIds] = useState<Set<string>>(
    () => new Set()
  );

  const [isAskOpen, setIsAskOpen] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [personalMessages, setPersonalMessages] = useState<ChatTurn[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('ambient:personalChat');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ChatTurn[]).slice(-30) : [];
    } catch {
      return [];
    }
  });
  const [isQuerying, setIsQuerying] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        'ambient:personalChat',
        JSON.stringify(personalMessages.slice(-30))
      );
    } catch {
      // Ignore quota errors
    }
  }, [personalMessages]);

  const showToast = (message: string, tone: ToastState['tone'] = 'neutral') => {
    setToast({ id: Date.now(), message, tone });
  };

  useEffect(() => {
    if (!toast || typeof window === 'undefined') return;
    const timeout = window.setTimeout(() => {
      setToast((curr) => (curr?.id === toast.id ? null : curr));
    }, 5200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // Global ⌘K / Ctrl+K shortcut for Ask Ambient drawer
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsAskOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Load persisted Relate graph and Cypher-detected nudges for active scenario
  useEffect(() => {
    let cancelled = false;
    setActiveScenarioId(scenarioId);
    setIsLoadingScenario(true);

    async function loadScenarioData() {
      const [fetchedGraph, fetchedNudges] = await Promise.all([
        getGraphData(scenarioId),
        getNudges(scenarioId),
      ]);
      if (cancelled) return;

      setGraphData(fetchedGraph);
      setNudges(fetchedNudges);
      setSelectedMeetingId('all');
      setDismissedIds(new Set());
      setInspectorOpen(false);
      setIsLoadingScenario(false);

      const defaultNudge = fetchedNudges[0] ?? null;
      setSelectedNudgeId(defaultNudge?.id ?? null);

      const targetNodeId =
        defaultNudge?.primaryNodeId ?? fetchedGraph.nodes[0]?.id ?? '';
      if (targetNodeId) {
        setSelectedNodeId(targetNodeId);
        const fetchedNeighborhood = await getGraphNeighborhood(
          targetNodeId,
          scenarioId,
          fetchedGraph
        );
        if (!cancelled) setNeighborhood(fetchedNeighborhood);
      }
    }

    void loadScenarioData();
    return () => {
      cancelled = true;
    };
  }, [scenarioId]);

  // Persist workspaceMode choice
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ambient:workspaceMode', workspaceMode);
    }
  }, [workspaceMode]);

  // Load private My Week Relate graph (./data/personal.rl) when switching to My Week
  useEffect(() => {
    if (workspaceMode !== 'personal') return;
    let cancelled = false;
    setIsPersonalLoading(true);
    async function loadPersonal() {
      try {
        const [state, aiStatus] = await Promise.all([
          getPersonalState(),
          getPersonalAiStatus(),
        ]);
        if (cancelled) return;
        setPersonalGraph(state.graph);
        setPersonalNudges(state.nudges);
        setPersonalProjects(state.projects);
        setPersonalAiStatus(aiStatus);
        const firstId = state.nudges[0]?.primaryNodeId ?? state.graph.nodes[0]?.id ?? '';
        setPersonalSelectedNodeId((curr) => curr || firstId);
      } catch (error) {
        if (!cancelled) {
          showToast(
            error instanceof Error ? error.message : 'Could not load My Week.',
            'error'
          );
        }
      } finally {
        if (!cancelled) setIsPersonalLoading(false);
      }
    }
    void loadPersonal();
    return () => {
      cancelled = true;
    };
  }, [workspaceMode]);

  // Keep personal 1-hop neighborhood in sync
  useEffect(() => {
    if (workspaceMode !== 'personal' || !personalSelectedNodeId || personalGraph.nodes.length === 0) {
      setPersonalNeighborhood(null);
      return;
    }
    let cancelled = false;
    void getGraphNeighborhood(personalSelectedNodeId, 'presentation_prep', personalGraph).then(
      (res) => {
        if (!cancelled) setPersonalNeighborhood(res);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceMode, personalSelectedNodeId, personalGraph]);

  // Keep selected 1-hop neighborhood in sync
  useEffect(() => {
    let cancelled = false;
    if (!selectedNodeId) return;
    async function loadNeighborhood() {
      const result = await getGraphNeighborhood(
        selectedNodeId,
        scenarioId,
        graphData
      );
      if (!cancelled) setNeighborhood(result);
    }
    void loadNeighborhood();
    return () => {
      cancelled = true;
    };
  }, [selectedNodeId, scenarioId, graphData]);

  // Filter nudges by selected upcoming meeting
  const selectedMeeting = useMemo(() => {
    if (selectedMeetingId === 'all') return null;
    return (
      graphData.nodes.find(
        (node) => node.id === selectedMeetingId && node.label === 'Event'
      ) ?? null
    );
  }, [graphData.nodes, selectedMeetingId]);

  const meetingNudges = useMemo(() => {
    if (!selectedMeeting) return nudges;
    return nudges.filter(
      (nudge) =>
        nudge.meetingId === selectedMeeting.id ||
        nudge.relatedNodeIds.includes(selectedMeeting.id)
    );
  }, [nudges, selectedMeeting]);

  const handleSelectMeeting = (meetingId: string) => {
    setSelectedMeetingId(meetingId);
    if (meetingId === 'all') {
      const first = nudges.find((n) => !dismissedIds.has(n.id)) ?? null;
      setSelectedNudgeId(first?.id ?? null);
      if (first) setSelectedNodeId(first.primaryNodeId);
      return;
    }

    const matchingNudge =
      nudges.find(
        (n) =>
          !dismissedIds.has(n.id) &&
          (n.meetingId === meetingId || n.relatedNodeIds.includes(meetingId))
      ) ?? null;

    setSelectedNudgeId(matchingNudge?.id ?? null);
    setSelectedNodeId(meetingId);
  };

  const handleResolveNudge = async (nudge: ProactiveNudge) => {
    if (!nudge.resolutionAction || resolvingNudgeId) return;
    setResolvingNudgeId(nudge.id);
    setIsGraphMutating(true);
    try {
      const result = await resolveAmbientRisk({
        scenarioId,
        nudgeId: nudge.id,
        actionType: nudge.resolutionAction.type,
        targetNodeId: nudge.resolutionAction.targetNodeId,
      });

      // Brief tactile Relay checkmark confirmation before clearing card
      setRecentlyResolvedIds((prev) => new Set(prev).add(nudge.id));
      await new Promise((resolve) => window.setTimeout(resolve, 420));

      setGraphData(result.graph);
      setNudges(result.nudges);
      setRecentlyResolvedIds((prev) => {
        const next = new Set(prev);
        next.delete(nudge.id);
        return next;
      });

      const nextFocusNudge =
        result.nudges.find(
          (item) =>
            !dismissedIds.has(item.id) &&
            (selectedMeetingId === 'all' ||
              item.meetingId === selectedMeetingId ||
              item.relatedNodeIds.includes(selectedMeetingId))
        ) ?? null;

      setSelectedNudgeId(nextFocusNudge?.id ?? null);
      if (nextFocusNudge) {
        setSelectedNodeId(nextFocusNudge.primaryNodeId);
      } else if (result.updatedNode) {
        setSelectedNodeId(result.updatedNode.id);
      }

      showToast(
        `${nudge.resolutionAction.label} — Relate updated & risk cleared.`,
        'success'
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not update resolution in Relate.';
      showToast(message, 'error');
    } finally {
      setResolvingNudgeId(null);
      setIsGraphMutating(false);
    }
  };

  const handleIngestSignal = async (
    signal: Omit<AmbientSignalInput, 'scenarioId'>
  ) => {
    setIsGraphMutating(true);
    try {
      const result = await ingestAmbientSignal({ ...signal, scenarioId });
      setGraphData(result.graph);

      const newlyTriggered = result.createdNode
        ? result.nudges.find((nudge) =>
            nudge.relatedNodeIds.includes(result.createdNode!.id)
          )
        : undefined;
      const orderedNudges = newlyTriggered
        ? [
            newlyTriggered,
            ...result.nudges.filter((nudge) => nudge.id !== newlyTriggered.id),
          ]
        : result.nudges;
      setNudges(orderedNudges);
      setDismissedIds(new Set());
      setSelectedMeetingId('all');

      const focusNodeId =
        newlyTriggered?.primaryNodeId ??
        result.createdNode?.id ??
        result.updatedNode?.id ??
        result.graph.nodes[0]?.id ??
        '';
      setSelectedNudgeId(newlyTriggered?.id ?? orderedNudges[0]?.id ?? null);
      if (focusNodeId) {
        setSelectedNodeId(focusNodeId);
        setNeighborhood(
          await getGraphNeighborhood(focusNodeId, scenarioId, result.graph)
        );
      }
      showToast('Signal saved to Relate; graph and risks refreshed.', 'success');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Signal could not be saved.';
      showToast(message, 'error');
      throw error;
    } finally {
      setIsGraphMutating(false);
    }
  };

  const handleScanLocalFolder = async (workspacePath?: string) => {
    setIsGraphMutating(true);
    setIsScanning(true);
    try {
      const result: AmbientScanResult = await scanLocalWorkspace(
        scenarioId,
        workspacePath
      );
      setGraphData(result.graph);
      setNudges(result.nudges);
      setDismissedIds(new Set());

      const scannedIds = new Set(
        result.graph.nodes
          .filter((node) => node.id.startsWith('scan_'))
          .map((node) => node.id)
      );
      const relatedNudge = result.nudges.find((nudge) =>
        nudge.relatedNodeIds.some((nodeId) => scannedIds.has(nodeId))
      );
      const focusNodeId =
        relatedNudge?.primaryNodeId ??
        result.graph.nodes.find((node) => scannedIds.has(node.id))?.id ??
        result.graph.nodes[0]?.id ??
        '';
      setSelectedNudgeId(relatedNudge?.id ?? result.nudges[0]?.id ?? null);
      if (focusNodeId) {
        setSelectedNodeId(focusNodeId);
        setNeighborhood(
          await getGraphNeighborhood(focusNodeId, scenarioId, result.graph)
        );
      }
      showToast(
        `Scanned ${result.scannedFiles.length} local files — merged ${result.addedOrUpdatedNodes} nodes & ${result.addedOrUpdatedEdges} edges.`,
        'success'
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Local folder scan failed.';
      showToast(message, 'error');
    } finally {
      setIsScanning(false);
      setIsGraphMutating(false);
    }
  };

  const handleResetDemoGraph = async () => {
    setIsGraphMutating(true);
    try {
      const result = await resetAmbientDemoGraph(scenarioId);
      setGraphData(result.graph);
      setNudges(result.nudges);
      setDismissedIds(new Set());
      setSelectedMeetingId('all');
      setInspectorOpen(false);
      const firstNudge = result.nudges[0] ?? null;
      setSelectedNudgeId(firstNudge?.id ?? null);
      const focusNodeId =
        firstNudge?.primaryNodeId ?? result.graph.nodes[0]?.id ?? '';
      if (focusNodeId) {
        setSelectedNodeId(focusNodeId);
        setNeighborhood(
          await getGraphNeighborhood(focusNodeId, scenarioId, result.graph)
        );
      }
      showToast('Demo graph restored to clean seeded state.', 'neutral');
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Demo graph could not be reset.';
      showToast(message, 'error');
    } finally {
      setIsGraphMutating(false);
    }
  };

  const handleSelectScenario = (nextScenarioId: ScenarioId) => {
    setScenarioId(nextScenarioId);
    setMessages([]);
  };

  const handleInspectNudge = (nudge: ProactiveNudge) => {
    setSelectedNudgeId(nudge.id);
    setSelectedNodeId(nudge.primaryNodeId);
  };

  const handleDismissNudge = (nudgeId: string) => {
    const nextDismissed = new Set(dismissedIds);
    nextDismissed.add(nudgeId);
    setDismissedIds(nextDismissed);
    if (selectedNudgeId === nudgeId) {
      const remaining = meetingNudges.find(
        (n) => n.id !== nudgeId && !nextDismissed.has(n.id)
      );
      setSelectedNudgeId(remaining?.id ?? null);
      if (remaining) {
        setSelectedNodeId(remaining.primaryNodeId);
      }
    }
  };

  const handleRestoreDismissed = () => {
    setDismissedIds(new Set());
  };

  const handleSelectNode = (nodeId: string, shouldOpenInspector = true) => {
    setSelectedNudgeId(null);
    setSelectedNodeId(nodeId);
    if (shouldOpenInspector) {
      setInspectorOpen(true);
    }
  };

  const handleSelectNodeFromTrace = (nodeId: string, nudgeId: string) => {
    setSelectedNudgeId(nudgeId);
    setSelectedNodeId(nodeId);
    setInspectorOpen(true);
  };

  const handleSendQuestion = async (question: string) => {
    const nowTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    const userTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: question,
      timestamp: nowTime,
    };

    if (workspaceMode === 'personal') {
      setPersonalMessages((prev) => [...prev, userTurn]);
    } else {
      setMessages((prev) => [...prev, userTurn]);
    }
    setIsQuerying(true);

    try {
      let result;
      if (workspaceMode === 'personal') {
        setPondPhase('thinking');
        setPondWhisper(
          personalAiStatus?.ollamaReachable
            ? `Thinking with ${personalAiStatus.model ?? 'qwen3.5:4b'}…`
            : 'Searching your Relate graph…'
        );
        const historyPayload = personalMessages.slice(-8).map((m) => ({
          role: m.role,
          content: m.text,
        }));
        const agentResponse = await runPersonalAgent(question, historyPayload);
        setPersonalGraph(agentResponse.graph);
        setPersonalNudges(agentResponse.nudges);
        setPersonalProjects(agentResponse.projects);
        result = agentResponse.queryResult;
        if (result.actionsTaken && result.actionsTaken.length > 0) {
          flashPondDone(
            `Updated ${result.actionsTaken.length} item${
              result.actionsTaken.length === 1 ? '' : 's'
            } in My Week`
          );
        } else {
          setPondPhase('idle');
          setPondWhisper(null);
        }
      } else {
        result = await queryContext(question, scenarioId);
      }
      const assistantTurn: ChatTurn = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        text: result.answer,
        timestamp: result.timestamp,
        queryResult: result,
      };
      if (workspaceMode === 'personal') {
        setPersonalMessages((prev) => [...prev, assistantTurn]);
      } else {
        setMessages((prev) => [...prev, assistantTurn]);
      }

      if (result.referencedNodeIds.length > 0) {
        if (workspaceMode === 'personal') {
          setPersonalSelectedNudgeId(null);
          setPersonalSelectedNodeId(result.referencedNodeIds[0]);
        } else {
          setSelectedNudgeId(null);
          setSelectedNodeId(result.referencedNodeIds[0]);
        }
      }
    } catch (error) {
      if (workspaceMode === 'personal') {
        setPondPhase('idle');
        setPondWhisper(null);
      }
      showToast(
        error instanceof Error ? error.message : 'Could not query Relate.',
        'error'
      );
    } finally {
      setIsQuerying(false);
    }
  };

  const handlePersonalCapture = async (payload: PersonalCapturePayload) => {
    setIsPersonalBusy(true);
    try {
      const result = await capturePersonalItem(payload);
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      if (result.createdNodes[0]) {
        setPersonalSelectedNodeId(result.createdNodes[0].id);
      }
      showToast(result.summary, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save item.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalSyncCalendar = async () => {
    setIsPersonalBusy(true);
    try {
      const result = await syncPersonalCalendar();
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      showToast(result.summary, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Mac Calendar sync failed.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalSyncMail = async () => {
    setIsPersonalBusy(true);
    try {
      const result = await syncPersonalMail();
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      showToast(result.summary, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Mail sync failed.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalCreateProject = async (title: string, description?: string) => {
    setIsPersonalBusy(true);
    try {
      const result = await createPersonalProject(title, description);
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      showToast(`Created project "${title}".`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not create project.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalAddWatchedPerson = async (input: {
    name: string;
    email?: string;
    projectId: string;
  }) => {
    setIsPersonalBusy(true);
    try {
      const result = await addWatchedPerson(input);
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      showToast(`Linked ${input.name || input.email} to project.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not add person.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalResolve = async (nudge: ProactiveNudge) => {
    if (!nudge.resolutionAction) return;
    setIsPersonalBusy(true);
    try {
      const result = await resolvePersonalRisk({
        nudgeId: nudge.id,
        actionType: nudge.resolutionAction.type,
        targetNodeId: nudge.resolutionAction.targetNodeId,
      });
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      showToast('Updated in your local Relate graph.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not mark resolved.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalClear = async () => {
    setIsPersonalBusy(true);
    try {
      const result = await clearPersonalWorkspace();
      setPersonalGraph(result.graph);
      setPersonalNudges(result.nudges);
      setPersonalProjects(result.projects);
      setPersonalSelectedNodeId('');
      setPersonalSelectedNudgeId(null);
      showToast('Cleared personal workspace.', 'neutral');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not clear workspace.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const applyPersonalState = (state: {
    graph: GraphData;
    nudges: ProactiveNudge[];
    projects: PersonalProjectSummary[];
  }) => {
    setPersonalGraph(state.graph);
    setPersonalNudges(state.nudges);
    setPersonalProjects(state.projects);
  };

  const handlePersonalScanFolder = async (folderPath: string, projectId?: string) => {
    setIsPersonalBusy(true);
    try {
      const result = await scanPersonalFolder(folderPath, projectId);
      applyPersonalState(result);
      showToast(result.summary, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Folder scan failed.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalCreateMeeting = async (input: {
    title: string;
    startsAt: string;
    location?: string;
    projectId?: string;
  }) => {
    setIsPersonalBusy(true);
    try {
      const result = await addPersonalMeeting(input);
      applyPersonalState(result);
      showToast(`Added meeting "${input.title}".`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not add meeting.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalUpdateItem = async (
    nodeId: string,
    updates: { title?: string; content?: string; status?: string; location?: string; startsAt?: string }
  ) => {
    setIsPersonalBusy(true);
    try {
      const result = await updatePersonalItem(nodeId, updates);
      applyPersonalState(result);
      showToast('Saved changes to your private Relate graph.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update item.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalDeleteItem = async (nodeId: string) => {
    setIsPersonalBusy(true);
    try {
      const result = await deletePersonalItem(nodeId);
      applyPersonalState(result);
      if (personalSelectedNodeId === nodeId) {
        setPersonalSelectedNodeId(result.graph.nodes[0]?.id ?? '');
      }
      showToast('Removed from your personal graph.', 'neutral');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete item.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalLinkItems = async (sourceId: string, targetId: string) => {
    setIsPersonalBusy(true);
    try {
      const result = await linkPersonalItems({ sourceId, targetId });
      applyPersonalState(result);
      showToast('Connected items in Relate.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not connect items.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalUnlinkItems = async (relId: string) => {
    setIsPersonalBusy(true);
    try {
      const result = await unlinkPersonalItems(relId);
      applyPersonalState(result);
      showToast('Removed connection.', 'neutral');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not remove connection.', 'error');
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalTriage = async (
    payload: Pick<PersonalCapturePayload, 'text' | 'file'>
  ): Promise<TriageProposal | null> => {
    setIsPersonalTriaging(true);
    setPondPhase('thinking');
    setPondWhisper(
      personalAiStatus?.ollamaReachable
        ? `Analyzing with ${personalAiStatus.model ?? 'qwen3.5:4b'}…`
        : 'Matching against your week…'
    );
    try {
      const proposal = await triagePersonalItem(payload);
      setPondPhase('idle');
      setPondWhisper(null);
      return proposal;
    } catch (error) {
      setPondPhase('idle');
      setPondWhisper(null);
      showToast(error instanceof Error ? error.message : 'Could not analyze item.', 'error');
      return null;
    } finally {
      setIsPersonalTriaging(false);
    }
  };

  const handlePersonalCommitTriage = async (
    payload: CommitTriagePayload
  ): Promise<boolean> => {
    setIsPersonalBusy(true);
    setPondPhase('filing');
    setPondWhisper(`Filing into ${payload.vaultFolder || 'Inbox'}…`);
    try {
      const result = await commitPersonalTriage(payload);
      applyPersonalState(result);
      flashPondDone(
        result.vaultPath
          ? `Filed into ~/AmbientVault/${payload.vaultFolder || 'Inbox'}`
          : result.summary
      );
      return true;
    } catch (error) {
      setPondPhase('idle');
      setPondWhisper(null);
      showToast(
        error instanceof Error ? error.message : 'Could not file item into vault.',
        'error'
      );
      return false;
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handlePersonalRevealVaultFile = async (vaultPath: string) => {
    try {
      await revealPersonalVaultFile(vaultPath);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Could not reveal file in Finder.',
        'error'
      );
    }
  };

  const handlePersonalOpenVaultFile = async (vaultPath: string) => {
    try {
      await openPersonalVaultFile(vaultPath);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Could not open file.',
        'error'
      );
    }
  };

  const handlePersonalMoveItemToProject = async (
    nodeId: string,
    targetProjectId: string
  ) => {
    setIsPersonalBusy(true);
    setPondPhase('filing');
    const proj = personalProjects.find((p) => p.id === targetProjectId);
    setPondWhisper(proj ? `Feeding to ${proj.title} koi…` : 'Moving item…');
    try {
      const result = await movePersonalItemToProject({ nodeId, targetProjectId });
      applyPersonalState(result);
      flashPondDone(result.summary);
    } catch (error) {
      setPondPhase('idle');
      setPondWhisper(null);
      showToast(
        error instanceof Error ? error.message : 'Could not move item to project.',
        'error'
      );
    } finally {
      setIsPersonalBusy(false);
    }
  };

  const handleAskAssistantFromNudge = (nudge: ProactiveNudge) => {
    setSelectedNudgeId(nudge.id);
    setSelectedNodeId(nudge.primaryNodeId);
    setIsAskOpen(true);
    void handleSendQuestion(nudge.suggestedQuestion);
  };

  const handleResetWorkspace = () => {
    setSelectedMeetingId('all');
    setDismissedIds(new Set());
    setInspectorOpen(false);
    const firstNudge = nudges[0] ?? null;
    setSelectedNudgeId(firstNudge?.id ?? null);
    if (firstNudge) {
      setSelectedNodeId(firstNudge.primaryNodeId);
    }
  };

  const activeNudge =
    meetingNudges.find((n) => n.id === selectedNudgeId) ?? null;

  const toastOverlay = (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
          className={`fixed left-1/2 z-50 -translate-x-1/2 max-w-[92vw] ${
            workspaceMode === 'personal' ? 'top-5' : 'bottom-4'
          }`}
        >
          <div
            className={`inline-flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-medium ambient-popover-shadow backdrop-blur-md ${
              toast.tone === 'success'
                ? 'border-emerald-700/20 bg-[#14352E]/92 text-white'
                : toast.tone === 'error'
                  ? 'border-red-300 bg-red-50/95 text-red-900'
                  : 'border-black/10 bg-[#141518]/90 text-white'
            }`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2
                className="h-3.5 w-3.5 shrink-0 text-emerald-300"
                aria-hidden="true"
              />
            ) : (
              <Info
                className="h-3.5 w-3.5 shrink-0 opacity-75"
                aria-hidden="true"
              />
            )}
            <span>{toast.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="ml-1 rounded-full p-0.5 opacity-65 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // Full-Screen Minimalist Apple × Living Koi Pond Workspace ("My Week")
  if (workspaceMode === 'personal') {
    return (
      <>
        <ApplePersonalShell
          graph={personalGraph}
          nudges={personalNudges}
          projects={personalProjects}
          aiStatus={personalAiStatus}
          isLoading={isPersonalLoading}
          isBusy={isPersonalBusy}
          isTriaging={isPersonalTriaging}
          isQuerying={isQuerying}
          messages={personalMessages}
          selectedNodeId={personalSelectedNodeId}
          selectedNudgeId={personalSelectedNudgeId}
          neighborhood={personalNeighborhood}
          inspectorOpenInGraph={personalInspectorOpen}
          onInspectorOpenInGraphChange={setPersonalInspectorOpen}
          onSelectGraphNode={(nodeId, openInspector) => {
            setPersonalSelectedNudgeId(null);
            setPersonalSelectedNodeId(nodeId);
            if (openInspector) setPersonalInspectorOpen(true);
          }}
          onClearGraphNudgeFocus={() => setPersonalSelectedNudgeId(null)}
          pondPhase={pondPhase}
          pondWhisper={pondWhisper}
          latestRipple={latestRipple}
          stillWater={stillWater}
          pondSoundEnabled={pondSoundEnabled}
          onToggleStillWater={() => setStillWater((prev) => !prev)}
          onTogglePondSound={() => {
            setPondSoundEnabled((prev) => {
              const next = !prev;
              pondAudio.setEnabled(next);
              return next;
            });
          }}
          onTriggerRipple={triggerPondRipple}
          onSetDropReady={(active) => {
            if (active) {
              setPondPhase('drop_ready');
            } else {
              setPondPhase((curr) => (curr === 'drop_ready' ? 'idle' : curr));
            }
          }}
          aiPaneOpen={isAskOpen}
          onAiPaneOpenChange={setIsAskOpen}
          onCapture={handlePersonalCapture}
          onTriage={handlePersonalTriage}
          onCommitTriage={handlePersonalCommitTriage}
          onSendQuestion={handleSendQuestion}
          onClearChatHistory={() => setPersonalMessages([])}
          onRevealVaultFile={handlePersonalRevealVaultFile}
          onOpenVaultFile={handlePersonalOpenVaultFile}
          onMoveItemToProject={handlePersonalMoveItemToProject}
          onSyncCalendar={handlePersonalSyncCalendar}
          onSyncMail={handlePersonalSyncMail}
          onScanFolder={handlePersonalScanFolder}
          onCreateProject={handlePersonalCreateProject}
          onAddWatchedPerson={handlePersonalAddWatchedPerson}
          onCreateMeeting={handlePersonalCreateMeeting}
          onUpdateItem={handlePersonalUpdateItem}
          onDeleteItem={handlePersonalDeleteItem}
          onLinkItems={handlePersonalLinkItems}
          onUnlinkItems={handlePersonalUnlinkItems}
          onResolveRisk={handlePersonalResolve}
          onClearPersonal={handlePersonalClear}
          onSwitchToDemo={() => {
            setIsAskOpen(false);
            setMessages([]);
            setWorkspaceMode('demo');
          }}
        />
        {toastOverlay}
      </>
    );
  }

  return (
    <div
      id="top"
      className="min-h-screen flex flex-col bg-[#F5F4F0] text-[#141518]"
    >
      {/* 1. Uncluttered Single-Row Top Bar (Hackathon Demo Mode) */}
      <TopBar
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={(mode) => {
          setWorkspaceMode(mode);
          setMessages([]);
        }}
        personalView={personalView}
        onChangePersonalView={setPersonalView}
        scenarios={scenarios}
        activeScenario={activeScenario}
        onSelectScenario={handleSelectScenario}
        selectedMeetingId={selectedMeetingId}
        onSelectMeeting={handleSelectMeeting}
        nudges={nudges.filter((n) => !dismissedIds.has(n.id))}
        onResetWorkspace={handleResetWorkspace}
        onOpenAskDrawer={() => setIsAskOpen(true)}
        graphNodes={graphData.nodes}
        isGraphMutating={isGraphMutating}
        isScanning={isScanning}
        onIngestSignal={handleIngestSignal}
        onResetDemoGraph={handleResetDemoGraph}
        onScanLocalFolder={handleScanLocalFolder}
      />

      {/* 2. Demo Radar Workspace (100% Untouched Seeded Meeting Readiness Radar) */}
      <main className="mx-auto flex w-full max-w-[1640px] flex-1 p-3.5 lg:p-4">
        <div className="grid w-full grid-cols-1 gap-4 items-stretch lg:grid-cols-[minmax(385px,36.5%)_1fr] lg:h-[calc(100vh-88px)] lg:min-h-[640px]">
          {/* Left Rail — Meeting Readiness Brief */}
          <div className="min-h-0 h-full">
            <NudgeFeed
              nudges={meetingNudges}
              isLoading={isLoadingScenario}
              selectedMeeting={selectedMeeting}
              selectedNudgeId={selectedNudgeId}
              dismissedIds={dismissedIds}
              resolvingNudgeId={resolvingNudgeId}
              recentlyResolvedIds={recentlyResolvedIds}
              onInspectNudge={handleInspectNudge}
              onResolveNudge={handleResolveNudge}
              onDismissNudge={handleDismissNudge}
              onRestoreDismissed={handleRestoreDismissed}
              onAskAssistant={handleAskAssistantFromNudge}
              onSelectNodeFromTrace={handleSelectNodeFromTrace}
              onResetDemoGraph={handleResetDemoGraph}
            />
          </div>

          {/* Main Hero Canvas — Connected Context Graph */}
          <div className="min-h-[480px] lg:min-h-0 h-full">
            <ContextGraphPanel
              nodes={graphData.nodes}
              relationships={graphData.relationships}
              selectedNodeId={selectedNodeId}
              activeNudge={activeNudge}
              neighborhood={neighborhood}
              inspectorOpen={inspectorOpen}
              onInspectorOpenChange={setInspectorOpen}
              onSelectNode={handleSelectNode}
              onClearNudgeFocus={() => setSelectedNudgeId(null)}
            />
          </div>
        </div>
      </main>

      {/* 3. On-Demand Ask Ambient Slide-Over Drawer (⌘K) */}
      <AskAmbientPanel
        open={isAskOpen}
        onClose={() => setIsAskOpen(false)}
        mode="demo"
        starterChips={activeScenario.starterChips}
        messages={messages}
        isQuerying={isQuerying}
        nodes={graphData.nodes}
        onSendQuestion={(question) => void handleSendQuestion(question)}
        onSelectReferencedNode={(nodeId) => {
          setIsAskOpen(false);
          handleSelectNode(nodeId, true);
        }}
        onClearHistory={() => setMessages([])}
      />

      {toastOverlay}
    </div>
  );
}
