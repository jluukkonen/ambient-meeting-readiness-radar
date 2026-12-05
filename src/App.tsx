/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState, useCallback } from 'react';
import {
  getScenarios,
  getScenarioDefinition,
  setActiveScenarioId,
  getNudges,
  getGraphNeighborhood,
  queryContext,
  evaluateLocalGraphQuery,
  ScenarioId,
  ProactiveNudge,
  GraphNeighborhood,
} from './data/mockGraphService';
import { TopBar } from './components/TopBar';
import { NudgeFeed } from './components/NudgeFeed';
import { ContextGraphPanel } from './components/ContextGraphPanel';
import { AskAmbientPanel, ChatTurn } from './components/AskAmbientPanel';

export default function App() {
  const scenarios = getScenarios();
  const [scenarioId, setScenarioId] = useState<ScenarioId>('presentation_prep');
  const activeScenario = getScenarioDefinition(scenarioId);

  const [nudges, setNudges] = useState<ProactiveNudge[]>(activeScenario.nudges);
  const [selectedNudgeId, setSelectedNudgeId] = useState<string | null>(
    activeScenario.nudges[0]?.id ?? null
  );
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    activeScenario.nudges[0]?.primaryNodeId ?? activeScenario.nodes[0].id
  );
  const [neighborhood, setNeighborhood] = useState<GraphNeighborhood | null>(
    null
  );

  const [activeViewSection, setActiveViewSection] = useState<
    'all' | 'nudges' | 'graph' | 'assistant'
  >('all');

  const buildInitialMessages = useCallback(
    (targetScenarioId: ScenarioId): ChatTurn[] => {
      const scenario = getScenarioDefinition(targetScenarioId);
      const initialQuestion = scenario.starterChips[0];
      const initialResult = evaluateLocalGraphQuery(
        initialQuestion,
        targetScenarioId
      );
      return [
        {
          id: `init-user-${targetScenarioId}`,
          role: 'user',
          text: initialQuestion,
          timestamp: initialResult.timestamp,
        },
        {
          id: `init-assistant-${targetScenarioId}`,
          role: 'assistant',
          text: initialResult.answer,
          timestamp: initialResult.timestamp,
          queryResult: initialResult,
        },
      ];
    },
    []
  );

  const [messages, setMessages] = useState<ChatTurn[]>(() =>
    buildInitialMessages('presentation_prep')
  );
  const [isQuerying, setIsQuerying] = useState(false);

  // Sync nudges and neighborhood via decoupled async service calls when scenario changes
  useEffect(() => {
    let cancelled = false;
    setActiveScenarioId(scenarioId);

    async function loadScenarioData() {
      const fetchedNudges = await getNudges(scenarioId);
      if (cancelled) return;
      setNudges(fetchedNudges);

      const defaultNudge = fetchedNudges[0] ?? null;
      setSelectedNudgeId(defaultNudge?.id ?? null);
      setDismissedIds(new Set());

      const targetNodeId =
        defaultNudge?.primaryNodeId ??
        getScenarioDefinition(scenarioId).nodes[0].id;
      setSelectedNodeId(targetNodeId);

      const fetchedNeighborhood = await getGraphNeighborhood(
        targetNodeId,
        scenarioId
      );
      if (!cancelled) {
        setNeighborhood(fetchedNeighborhood);
      }
    }

    loadScenarioData();
    return () => {
      cancelled = true;
    };
  }, [scenarioId]);

  // Update 1-hop neighborhood whenever selectedNodeId changes
  useEffect(() => {
    let cancelled = false;
    async function loadNeighborhood() {
      const result = await getGraphNeighborhood(selectedNodeId, scenarioId);
      if (!cancelled) {
        setNeighborhood(result);
      }
    }
    loadNeighborhood();
    return () => {
      cancelled = true;
    };
  }, [selectedNodeId, scenarioId]);

  const handleSelectScenario = (nextScenarioId: ScenarioId) => {
    setScenarioId(nextScenarioId);
    setMessages(buildInitialMessages(nextScenarioId));
  };

  const handleInspectNudge = (nudge: ProactiveNudge) => {
    setSelectedNudgeId(nudge.id);
    setSelectedNodeId(nudge.primaryNodeId);
  };

  const handleDismissNudge = (nudgeId: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(nudgeId);
      return next;
    });
    if (selectedNudgeId === nudgeId) {
      const remaining = nudges.find(
        (n) => n.id !== nudgeId && !dismissedIds.has(n.id)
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

  const handleSelectNode = (nodeId: string) => {
    setSelectedNudgeId(null);
    setSelectedNodeId(nodeId);
  };

  const handleSelectNodeFromTrace = (nodeId: string, nudgeId: string) => {
    setSelectedNudgeId(nudgeId);
    setSelectedNodeId(nodeId);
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

    setMessages((prev) => [...prev, userTurn]);
    setIsQuerying(true);

    try {
      const result = await queryContext(question, scenarioId);
      const assistantTurn: ChatTurn = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        text: result.answer,
        timestamp: result.timestamp,
        queryResult: result,
      };
      setMessages((prev) => [...prev, assistantTurn]);

      if (result.referencedNodeIds.length > 0) {
        setSelectedNudgeId(null);
        setSelectedNodeId(result.referencedNodeIds[0]);
      }
    } finally {
      setIsQuerying(false);
    }
  };

  const handleAskAssistantFromNudge = (nudge: ProactiveNudge) => {
    setSelectedNudgeId(nudge.id);
    setSelectedNodeId(nudge.primaryNodeId);
    handleSendQuestion(nudge.suggestedQuestion);
  };

  const handleResetWorkspace = () => {
    setActiveViewSection('all');
    setDismissedIds(new Set());
    const firstNudge = nudges[0] ?? null;
    setSelectedNudgeId(firstNudge?.id ?? null);
    if (firstNudge) {
      setSelectedNodeId(firstNudge.primaryNodeId);
    }
  };

  const activeNudge =
    nudges.find((n) => n.id === selectedNudgeId) ?? null;

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* 1. Top Status Bar */}
      <TopBar
        scenarios={scenarios}
        activeScenario={activeScenario}
        onSelectScenario={handleSelectScenario}
        activeViewSection={activeViewSection}
        onSelectViewSection={setActiveViewSection}
        onResetWorkspace={handleResetWorkspace}
      />

      {/* Context Summary Subbar */}
      <div className="px-6 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900">
            Local-First Context Graph
          </span>
          <span aria-hidden="true">·</span>
          <span>{activeScenario.description}</span>
        </div>
        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
          {activeScenario.activeContextSummary}
        </div>
      </div>

      {/* Main 3-Column Dashboard Viewport */}
      <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
        <div
          className={`grid gap-5 items-stretch ${
            activeViewSection === 'all'
              ? 'grid-cols-1 lg:grid-cols-12 lg:h-[calc(100vh-132px)] lg:min-h-[680px]'
              : 'grid-cols-1 max-w-4xl mx-auto min-h-[680px]'
          }`}
        >
          {/* 2. Left Column — "Proactive Nudges" (Ambient Feed) */}
          {(activeViewSection === 'all' || activeViewSection === 'nudges') && (
            <div
              className={
                activeViewSection === 'all' ? 'lg:col-span-4 h-full min-h-0' : 'h-full'
              }
            >
              <NudgeFeed
                nudges={nudges}
                selectedNudgeId={selectedNudgeId}
                dismissedIds={dismissedIds}
                onInspectNudge={handleInspectNudge}
                onDismissNudge={handleDismissNudge}
                onRestoreDismissed={handleRestoreDismissed}
                onAskAssistant={handleAskAssistantFromNudge}
                onSelectNodeFromTrace={handleSelectNodeFromTrace}
              />
            </div>
          )}

          {/* 3. Center Column — "Connected Context Graph" */}
          {(activeViewSection === 'all' || activeViewSection === 'graph') && (
            <div
              className={
                activeViewSection === 'all' ? 'lg:col-span-5 h-full min-h-0' : 'h-full'
              }
            >
              <ContextGraphPanel
                nodes={activeScenario.nodes}
                relationships={activeScenario.relationships}
                selectedNodeId={selectedNodeId}
                activeNudge={activeNudge}
                neighborhood={neighborhood}
                onSelectNode={handleSelectNode}
                onClearNudgeFocus={() => setSelectedNudgeId(null)}
              />
            </div>
          )}

          {/* 4. Right Column — "Ask Ambient" (Chat Panel) */}
          {(activeViewSection === 'all' ||
            activeViewSection === 'assistant') && (
            <div
              className={
                activeViewSection === 'all' ? 'lg:col-span-3 h-full min-h-0' : 'h-full'
              }
            >
              <AskAmbientPanel
                starterChips={activeScenario.starterChips}
                messages={messages}
                isQuerying={isQuerying}
                nodes={activeScenario.nodes}
                onSendQuestion={handleSendQuestion}
                onSelectReferencedNode={handleSelectNode}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
