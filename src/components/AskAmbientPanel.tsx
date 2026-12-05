import React, { useState } from 'react';
import { Send } from 'lucide-react';
import {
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
  starterChips: string[];
  messages: ChatTurn[];
  isQuerying: boolean;
  nodes: GraphNode[];
  onSendQuestion: (question: string) => void;
  onSelectReferencedNode: (nodeId: string) => void;
}

export const AskAmbientPanel: React.FC<AskAmbientPanelProps> = ({
  starterChips,
  messages,
  isQuerying,
  nodes,
  onSendQuestion,
  onSelectReferencedNode,
}) => {
  const [inputValue, setInputValue] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isQuerying) return;
    setInputValue('');
    onSendQuestion(trimmed);
  };

  const getNodeById = (id: string) => nodes.find((n) => n.id === id);

  const renderFormattedText = (rawText: string, isUser: boolean) => {
    const lines = rawText.split('\n');
    return lines.map((line, lineIdx) => {
      // Split by **bold** or `code`
      const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
      return (
        <p key={lineIdx} className={lineIdx > 0 ? 'mt-1.5' : ''}>
          {tokens.map((token, tokenIdx) => {
            if (token.startsWith('**') && token.endsWith('**')) {
              return (
                <strong
                  key={tokenIdx}
                  className={isUser ? 'font-semibold text-white' : 'font-semibold text-slate-900'}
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
                      ? 'font-mono text-[11px] bg-slate-800 px-1 py-0.5 rounded'
                      : 'font-mono text-[11px] text-slate-900 bg-slate-100 px-1 py-0.5 rounded'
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

  return (
    <section
      aria-labelledby="ask-ambient-heading"
      className="flex flex-col h-full bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="p-4 border-b border-slate-200 shrink-0">
        <h2
          id="ask-ambient-heading"
          className="text-base font-semibold text-slate-900 font-display"
        >
          Ask Ambient
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          <span>Context-grounded reasoning</span>
          <span aria-hidden="true"> · </span>
          <span>Zero cloud telemetry by default</span>
        </p>

        {/* Starter Chips */}
        <div className="mt-3 space-y-1.5">
          <div className="text-xs font-medium text-slate-600">
            Suggested Graph Queries
          </div>
          <div className="flex flex-wrap gap-1.5">
            {starterChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isQuerying}
                onClick={() => onSendQuestion(chip)}
                className="px-2.5 py-1.5 text-xs text-left font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chat Message History */}
      <div
        aria-live="polite"
        className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F8FAFC]"
      >
        {messages.map((turn) => (
          <div
            key={turn.id}
            className={`flex flex-col ${
              turn.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1 tabular-nums">
              <span className="font-medium text-slate-700">
                {turn.role === 'user' ? 'You' : 'Ambient'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{turn.timestamp}</span>
              {turn.queryResult && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {turn.queryResult.source === 'gemini'
                      ? 'Gemini + Graph Grounded'
                      : 'Local Graph Engine'}
                  </span>
                </>
              )}
            </div>

            <div
              className={`max-w-[95%] rounded-lg p-3 text-xs leading-relaxed ${
                turn.role === 'user'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-800 border border-slate-200'
              }`}
            >
              <div>{renderFormattedText(turn.text, turn.role === 'user')}</div>

              {/* Referenced Graph Nodes */}
              {turn.queryResult &&
                turn.queryResult.referencedNodeIds.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200 space-y-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Referenced Graph Entities (click to inspect):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {turn.queryResult.referencedNodeIds.map((nodeId) => {
                        const node = getNodeById(nodeId);
                        if (!node) return null;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => onSelectReferencedNode(node.id)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {node.label}: {node.title}
                          </button>
                        );
                      })}
                    </div>
                    <div className="pt-1">
                      <code className="block font-mono text-[10px] text-slate-600 bg-slate-50 px-2 py-1 rounded border border-slate-200 break-words">
                        {turn.queryResult.cypherExecuted}
                      </code>
                    </div>
                  </div>
                )}
            </div>
          </div>
        ))}

        {isQuerying && (
          <div className="p-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
            Traversing local context graph relationships...
          </div>
        )}
      </div>

      {/* Chat Input Form */}
      <form
        onSubmit={handleSubmit}
        className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
      >
        <label htmlFor="ask-ambient-input" className="sr-only">
          Ask a question about your connected context
        </label>
        <input
          id="ask-ambient-input"
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Ask about files, events, tasks, or people..."
          className="flex-1 px-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus-visible:outline-2 focus-visible:outline-slate-900"
        />
        <button
          type="submit"
          disabled={!inputValue.trim() || isQuerying}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Ask</span>
        </button>
      </form>
    </section>
  );
};
