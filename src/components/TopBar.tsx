import React from 'react';
import {
  ScenarioDefinition,
  ScenarioId,
} from '../data/mockGraphService';

interface TopBarProps {
  scenarios: ScenarioDefinition[];
  activeScenario: ScenarioDefinition;
  onSelectScenario: (scenarioId: ScenarioId) => void;
  activeViewSection: 'all' | 'nudges' | 'graph' | 'assistant';
  onSelectViewSection: (section: 'all' | 'nudges' | 'graph' | 'assistant') => void;
  onResetWorkspace: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  scenarios,
  activeScenario,
  onSelectScenario,
  activeViewSection,
  onSelectViewSection,
  onResetWorkspace,
}) => {
  return (
    <header className="flex items-center justify-between gap-8 px-6 py-3.5 bg-white border-b border-slate-200 shrink-0">
      {/* Zone 1: Single text element wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onResetWorkspace();
        }}
        className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-900"
      >
        Ambient
      </a>

      {/* Zone 2: Concise single-line navigation links */}
      <nav
        aria-label="Workspace sections"
        className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
      >
        <button
          type="button"
          onClick={() => onSelectViewSection('all')}
          className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeViewSection === 'all'
              ? 'text-slate-900 underline underline-offset-4'
              : 'hover:text-slate-900'
          }`}
        >
          Workspace Overview
        </button>
        <button
          type="button"
          onClick={() => onSelectViewSection('nudges')}
          className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeViewSection === 'nudges'
              ? 'text-slate-900 underline underline-offset-4'
              : 'hover:text-slate-900'
          }`}
        >
          Proactive Nudges
        </button>
        <button
          type="button"
          onClick={() => onSelectViewSection('graph')}
          className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeViewSection === 'graph'
              ? 'text-slate-900 underline underline-offset-4'
              : 'hover:text-slate-900'
          }`}
        >
          Context Graph
        </button>
        <button
          type="button"
          onClick={() => onSelectViewSection('assistant')}
          className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeViewSection === 'assistant'
              ? 'text-slate-900 underline underline-offset-4'
              : 'hover:text-slate-900'
          }`}
        >
          Ask Ambient
        </button>
      </nav>

      {/* Zone 3: Scenario Switcher Action */}
      <div className="flex items-center gap-3 shrink-0">
        <label
          htmlFor="scenario-switcher"
          className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline"
        >
          Scenario
        </label>
        <select
          id="scenario-switcher"
          aria-label="Scenario Switcher"
          value={activeScenario.id}
          onChange={(e) => onSelectScenario(e.target.value as ScenarioId)}
          className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-lg hover:border-slate-400 focus-visible:outline-2 focus-visible:outline-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {scenarios.map((scenario) => (
            <option key={scenario.id} value={scenario.id}>
              {scenario.name}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
};
