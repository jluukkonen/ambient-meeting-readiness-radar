import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiProviderStatus,
  ContextQueryResult,
  GraphNode,
} from '../data/mockGraphService';

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  queryResult?: ContextQueryResult;
}

interface AskAmbientPanelProps {
  open: boolean;
  onClose: () => void;
  mode?: 'demo' | 'personal';
  aiStatus?: AiProviderStatus | null;
  starterChips: string[];
  messages: ChatTurn[];
  isQuerying: boolean;
  nodes: GraphNode[];
  onSendQuestion: (question: string) => void;
  onSelectReferencedNode: (nodeId: string) => void;
  onClearHistory: () => void;
}

const NODE_DOT: Record<string, string> = {
  Event: 'bg-amber-500',
  Document: 'bg-blue-600',
  Person: 'bg-violet-600',
  Task: 'bg-red-600',
  Project: 'bg-emerald-600',
};

export const AskAmbientPanel: React.FC<AskAmbientPanelProps> = ({
  open,
  onClose,
  mode = 'demo',
  aiStatus = null,
  starterChips,
  messages,
  isQuerying,
  nodes,
  onSendQuestion,
  onSelectReferencedNode,
  onClearHistory,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [expandedCypherTurns, setExpandedCypherTurns] = useState<Set<string>>(
    () => new Set()
  );
  const historyRef = useRef<HTMLDivElement | null>(null);
  const lastTurnRef = useRef<HTMLDivElement | null>(null);
  const cypherRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 140);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    if (isQuerying && historyRef.current) {
      historyRef.current.scrollTo({
        top: historyRef.current.scrollHeight,
        behavior: 'smooth',
      });
      return;
    }
    if (lastTurnRef.current) {
      lastTurnRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [messages.length, isQuerying, open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isQuerying) return;
    setInputValue('');
    onSendQuestion(trimmed);
  };

  const toggleTurnCypher = (turnId: string) => {
    const willOpen = !expandedCypherTurns.has(turnId);
    setExpandedCypherTurns((prev) => {
      const next = new Set(prev);
      if (next.has(turnId)) next.delete(turnId);
      else next.add(turnId);
      return next;
    });
    if (willOpen) {
      window.setTimeout(() => {
        cypherRefs.current[turnId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }, 220);
    }
  };

  const getNodeById = (id: string) => nodes.find((n) => n.id === id);

  const renderFormattedText = (rawText: string, isUser: boolean) => {
    const lines = rawText.split('\n');
    return lines.map((line, lineIdx) => {
      const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
      return (
        <p key={lineIdx} className={lineIdx > 0 ? 'mt-1.5' : ''}>
          {tokens.map((token, tokenIdx) => {
            if (token.startsWith('**') && token.endsWith('**')) {
              return (
                <strong
                  key={tokenIdx}
                  className={
                    isUser
                      ? 'font-semibold text-white'
                      : 'font-semibold text-[#141518]'
                  }
                >
                  {token.slice(2, -2)}
                </strong>
              );
            }
            if (token.startsWith('`') && token.endsWith('`')) {
              return (
                <code
                  key={tokenIdx}
                  className={
                    isUser
                      ? 'rounded bg-white/15 px-1 py-0.5 font-mono text-[11px] text-white'
                      : 'rounded bg-[#F5F4F0] px-1 py-0.5 font-mono text-[11px] text-[#141518] border border-black/[0.06]'
                  }
                >
                  {token.slice(1, -1)}
                </code>
              );
            }
            return <React.Fragment key={tokenIdx}>{token}</React.Fragment>;
          })}
        </p>
      );
    });
  };

  const hasDraft = inputValue.trim().length > 0;
  const haloStrength = Math.min(1, inputValue.trim().length / 18);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end">
          {/* Subtle dim backdrop — click to close while keeping graph faintly visible */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#141518]/20 backdrop-blur-[1.5px]"
            aria-hidden="true"
          />

          {/* Slide-over Ask Ambient Drawer */}
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-ambient-heading"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 400, damping: 36 }}
            className="relative z-10 flex h-full w-full max-w-[440px] flex-col border-l border-black/[0.09] bg-white ambient-popover-shadow"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.07] px-5 py-3.5 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2
                    id="ask-ambient-heading"
                    className="font-display text-[15px] font-bold tracking-[-0.015em] text-[#141518]"
                  >
                    Ask Ambient
                  </h2>
                  {mode === 'personal' && aiStatus?.ollamaReachable ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700/20 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] text-emerald-800">
                      <Cpu className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                      {aiStatus.model ?? 'qwen3.5:4b'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[10px] text-[#6F727A]">
                      <Database className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                      Relate Grounded
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] text-[#767982]">
                  {mode === 'personal'
                    ? aiStatus?.ollamaReachable
                      ? 'Local Ollama agent · can organize, create tasks & link your week'
                      : 'Private Relate graph retrieval · start Ollama for active tool calling'
                    : 'Full-text + 1-hop local graph retrieval · zero cloud required'}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearHistory}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="rounded-lg p-1.5 text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Ask Ambient drawer"
                  className="rounded-lg p-1.5 text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Body: Clean Empty State with Starter Chips OR Grounded Conversation */}
            <div
              ref={historyRef}
              aria-live="polite"
              className="flex-1 overflow-y-auto ambient-scroll bg-[#FAF9F6] px-5 py-4 space-y-4"
            >
              {messages.length === 0 ? (
                <div className="flex h-full flex-col justify-center py-6">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-black/[0.08] bg-white shadow-xs">
                    <Sparkles className="h-5 w-5 text-[#141518]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-center font-display text-base font-semibold tracking-[-0.015em] text-[#141518]">
                    {mode === 'personal'
                      ? 'Ask or instruct your local AI'
                      : 'Query your local meeting graph'}
                  </h3>
                  <p className="mt-1 text-center text-xs leading-relaxed text-[#6F727A] max-w-[310px] mx-auto">
                    {mode === 'personal'
                      ? 'Ask what matters before your next meeting, or tell Ambient to create projects, watch people, add tasks, or connect items.'
                      : 'Ask about upcoming meetings, stakeholder feedback, scanned workspace files, or open blockers.'}
                  </p>

                  <div className="mt-6 space-y-2">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#767982]">
                      Suggested Questions
                    </div>
                    <div className="space-y-1.5">
                      {starterChips.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={isQuerying}
                          onClick={() => onSendQuestion(chip)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-black/[0.08] bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:border-[#141518]/30 hover:bg-[#FCFBF8] transition-all cursor-pointer disabled:opacity-50"
                        >
                          <span>{chip}</span>
                          <ArrowUp
                            className="h-3.5 w-3.5 shrink-0 rotate-45 text-[#8E919A]"
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((turn, idx) => {
                    const isCypherVisible = expandedCypherTurns.has(turn.id);
                    return (
                      <motion.div
                        key={turn.id}
                        ref={idx === messages.length - 1 ? lastTurnRef : undefined}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18 }}
                        className={`flex flex-col ${
                          turn.role === 'user' ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] text-[#767982] tabular-nums">
                          <span className="font-semibold text-[#4B4E57]">
                            {turn.role === 'user' ? 'You' : 'Ambient'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{turn.timestamp}</span>
                          {turn.queryResult && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {turn.queryResult.model
                                  ? `Ollama · ${turn.queryResult.model}`
                                  : turn.queryResult.source === 'gemini'
                                    ? 'Gemini + Relate'
                                    : 'Local Relate Engine'}
                              </span>
                            </>
                          )}
                        </div>

                        <div
                          className={`max-w-[94%] rounded-2xl px-3.5 py-3 text-xs leading-relaxed ${
                            turn.role === 'user'
                              ? 'bg-[#141518] text-white'
                              : 'border border-black/[0.08] bg-white text-[#23252B] ambient-card-shadow'
                          }`}
                        >
                          <div>
                            {renderFormattedText(turn.text, turn.role === 'user')}
                          </div>

                          {/* Executed Agent Actions (Personal AI Tool Calls) */}
                          {turn.queryResult?.actionsTaken &&
                            turn.queryResult.actionsTaken.length > 0 && (
                              <div className="mt-2.5 space-y-1 rounded-xl border border-emerald-700/15 bg-emerald-50/70 px-2.5 py-2">
                                <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-emerald-800">
                                  Actions Taken in Relate
                                </div>
                                <ul className="space-y-1">
                                  {turn.queryResult.actionsTaken.map((action, aIdx) => (
                                    <li
                                      key={aIdx}
                                      className="flex items-start gap-1.5 text-[11px] font-medium text-emerald-950"
                                    >
                                      <CheckCircle2
                                        className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600"
                                        aria-hidden="true"
                                      />
                                      <span>{action}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                          {/* Referenced Graph Entities + Expandable Cypher */}
                          {turn.queryResult && (
                            <div className="mt-3 space-y-2.5 border-t border-black/[0.07] pt-2.5">
                              {turn.queryResult.referencedNodeIds.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#767982]">
                                    Referenced Entities
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {turn.queryResult.referencedNodeIds.map(
                                      (nodeId) => {
                                        const node = getNodeById(nodeId);
                                        if (!node) return null;
                                        return (
                                          <button
                                            key={node.id}
                                            type="button"
                                            onClick={() =>
                                              onSelectReferencedNode(node.id)
                                            }
                                            className="inline-flex max-w-[240px] items-center gap-1.5 rounded-full border border-black/[0.09] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#141518] hover:border-[#141518]/35 hover:bg-white transition-colors cursor-pointer"
                                          >
                                            <span
                                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                                NODE_DOT[node.label] ?? 'bg-stone-500'
                                              }`}
                                              aria-hidden="true"
                                            />
                                            <span className="truncate">
                                              {node.title}
                                            </span>
                                          </button>
                                        );
                                      }
                                    )}
                                  </div>
                                </div>
                              )}

                              <div>
                                <button
                                  type="button"
                                  aria-expanded={isCypherVisible}
                                  onClick={() => toggleTurnCypher(turn.id)}
                                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                    isCypherVisible
                                      ? 'bg-[#10151E] text-sky-200'
                                      : 'bg-[#F5F4F0] text-[#555861] hover:bg-[#ECEAE4] hover:text-[#141518]'
                                  }`}
                                >
                                  <Code2 className="h-3 w-3" aria-hidden="true" />
                                  <span>
                                    {isCypherVisible
                                      ? 'Hide executed Cypher'
                                      : 'View executed Cypher'}
                                  </span>
                                </button>

                                <AnimatePresence initial={false}>
                                  {isCypherVisible && (
                                    <motion.div
                                      initial={{ opacity: 0, height: 0 }}
                                      animate={{ opacity: 1, height: 'auto' }}
                                      exit={{ opacity: 0, height: 0 }}
                                      transition={{ duration: 0.18 }}
                                      className="overflow-hidden"
                                    >
                                      <div
                                        ref={(el) => {
                                          cypherRefs.current[turn.id] = el;
                                        }}
                                        className="mt-2 rounded-xl border border-slate-800 ambient-blueprint p-2.5"
                                      >
                                        <pre className="whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-sky-100/95">
                                          {turn.queryResult.cypherExecuted}
                                        </pre>
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </div>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}

                  {isQuerying && (
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-white px-3.5 py-2.5 text-xs text-[#555861]">
                      <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
                      <span>
                        {mode === 'personal' && aiStatus?.ollamaReachable
                          ? `Thinking with ${aiStatus.model ?? 'qwen3.5:4b'} & Relate…`
                          : 'Querying Relate full-text index & subgraph…'}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Composer (Send-Halo inspired) */}
            <form
              onSubmit={handleSubmit}
              className="border-t border-black/[0.07] bg-white px-4 py-3.5 shrink-0"
            >
              <label htmlFor="ask-ambient-input" className="sr-only">
                Ask a question about your connected context
              </label>
              <div className="flex items-center gap-2 rounded-full border border-black/12 bg-[#FAF9F6] pl-4 pr-1.5 py-1.5 focus-within:border-[#141518]/40 focus-within:bg-white transition-colors">
                <input
                  ref={inputRef}
                  id="ask-ambient-input"
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={
                    mode === 'personal'
                      ? 'Ask about your week or tell Ambient what to organize…'
                      : 'Ask about files, meetings, budget review…'
                  }
                  className="flex-1 bg-transparent text-xs text-[#141518] placeholder:text-[#8E919A] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!hasDraft || isQuerying}
                  aria-label="Ask Ambient"
                  style={{
                    boxShadow: hasDraft
                      ? `0 0 0 ${2 + haloStrength * 3}px rgba(20, 22, 26, ${0.08 + haloStrength * 0.14})`
                      : 'none',
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                    hasDraft
                      ? 'bg-[#141518] text-white hover:bg-[#2A2C32]'
                      : 'bg-[#E5E3DC] text-[#8E919A]'
                  }`}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
