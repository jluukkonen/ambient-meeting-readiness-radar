import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';
import {
  AmbientSignalInput,
  AmbientSignalType,
  GraphNode,
  RelationshipType,
  ScenarioId,
} from '../data/mockGraphService';

interface AmbientSignalDialogProps {
  open: boolean;
  scenarioId: ScenarioId;
  scenarioName?: string;
  nodes: GraphNode[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (signal: Omit<AmbientSignalInput, 'scenarioId'>) => Promise<void>;
}

interface SignalDraft {
  signalType: AmbientSignalType;
  title: string;
  content: string;
  relationshipType: RelationshipType;
}

const RELATIONSHIPS: RelationshipType[] = [
  'NEEDS_REVIEW',
  'AUTHORED_BY',
  'BLOCKS',
  'PREPARES_FOR',
  'ATTENDS',
  'MENTIONS',
];

const PRESETS_BY_SCENARIO: Record<ScenarioId, SignalDraft[]> = {
  presentation_prep: [
    {
      signalType: 'email_feedback',
      title: 'Incoming Email: Sarah requests budget slide update',
      content:
        'Sarah asked for the budget slide to be updated before the upcoming presentation.',
      relationshipType: 'NEEDS_REVIEW',
    },
    {
      signalType: 'file_modified',
      title: 'File Modified: pitch_v2.pptx updated locally',
      content:
        'Updated Slide 14 unit economics and latency numbers to match stakeholder feedback.',
      relationshipType: 'NEEDS_REVIEW',
    },
    {
      signalType: 'task_blocker',
      title: 'New Task Blocker detected',
      content: 'A newly detected task is blocking the active project milestone.',
      relationshipType: 'BLOCKS',
    },
  ],
  normal_workday: [
    {
      signalType: 'email_feedback',
      title: 'Incoming Note: Alex adds WAL memory target',
      content:
        'Alex flagged a new WAL memory budget note for rfc_09_local_graph.md before the Weekly Architecture Sync.',
      relationshipType: 'NEEDS_REVIEW',
    },
    {
      signalType: 'file_modified',
      title: 'File Modified: rfc_09_local_graph.md updated locally',
      content:
        'Added WAL compaction memory overhead benchmarks from Alex Rivera’s pairing notes.',
      relationshipType: 'NEEDS_REVIEW',
    },
    {
      signalType: 'task_blocker',
      title: 'New Blocker: Fix WAL snapshot checksum',
      content: 'Regression in snapshot checksum validation blocks the Relate Local Engine milestone.',
      relationshipType: 'BLOCKS',
    },
  ],
};

function defaultTarget(signalType: AmbientSignalType, nodes: GraphNode[]): string {
  if (signalType === 'task_blocker') {
    return nodes.find((node) => node.label === 'Project')?.id ?? '';
  }
  if (signalType === 'calendar_invite') {
    return nodes.find((node) => node.label === 'Person')?.id ?? '';
  }
  const preferred = nodes.find(
    (node) => node.title === 'pitch_v2.pptx' || node.title === 'rfc_09_local_graph.md'
  );
  return preferred?.id ?? nodes.find((node) => node.label === 'Document')?.id ?? '';
}

function defaultRelationship(signalType: AmbientSignalType): RelationshipType {
  if (signalType === 'task_blocker') return 'BLOCKS';
  if (signalType === 'calendar_invite') return 'ATTENDS';
  return 'NEEDS_REVIEW';
}

export const AmbientSignalDialog: React.FC<AmbientSignalDialogProps> = ({
  open,
  scenarioId,
  scenarioName,
  nodes,
  busy,
  onClose,
  onSubmit,
}) => {
  const [signalType, setSignalType] = useState<AmbientSignalType>('email_feedback');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [relationshipType, setRelationshipType] =
    useState<RelationshipType>('NEEDS_REVIEW');
  const [targetNodeId, setTargetNodeId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTargetNodeId(defaultTarget(signalType, nodes));
  }, [signalType, scenarioId, nodes]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const submit = async (
    draft: SignalDraft,
    targetId: string = defaultTarget(draft.signalType, nodes)
  ) => {
    setError(null);
    try {
      await onSubmit({
        signalType: draft.signalType,
        title: draft.title,
        content: draft.content,
        relationshipType: draft.relationshipType,
        targetNodeId: targetId || undefined,
      });
      setTitle('');
      setContent('');
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Signal could not be saved.'
      );
    }
  };

  const presets = PRESETS_BY_SCENARIO[scenarioId] ?? PRESETS_BY_SCENARIO.presentation_prep;
  const isFileModified = signalType === 'file_modified';
  const selectedTargetNode = nodes.find((n) => n.id === targetNodeId);

  const submitCustom = async (event: React.FormEvent) => {
    event.preventDefault();
    const effectiveTitle = isFileModified
      ? `File Modified: ${selectedTargetNode?.title ?? 'Document'} updated locally`
      : title;
    await submit(
      { signalType, title: effectiveTitle, content, relationshipType },
      targetNodeId
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141518]/35 p-4 backdrop-blur-[3px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) onClose();
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="signal-dialog-title"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto ambient-scroll rounded-2xl border border-black/[0.09] bg-white p-6 ambient-popover-shadow"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-[#767982]">
                  <Sparkles className="h-3 w-3 text-[#C2410C]" aria-hidden="true" />
                  <span>Live Relate Graph Write</span>
                </div>
                <h2
                  id="signal-dialog-title"
                  className="mt-1 text-lg font-semibold tracking-tight text-[#141518] font-display"
                >
                  Simulate Ambient Signal
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6F727A]">
                  Write a synthetic file edit, feedback note, or blocker directly into{' '}
                  <code className="rounded bg-[#F5F4F0] px-1 py-0.5 text-[11px] text-[#141518]">
                    ambient.rl
                  </code>{' '}
                  and re-run Cypher readiness detection immediately.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close signal dialog"
                onClick={onClose}
                disabled={busy}
                className="rounded-lg p-2 text-[#767982] hover:bg-[#F5F4F0] hover:text-[#141518] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 grid gap-2.5 md:grid-cols-3">
              {presets.map((preset) => (
                <button
                  key={preset.signalType}
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(preset)}
                  className="group rounded-xl border border-black/[0.08] bg-[#FAF9F6] p-3.5 text-left transition-all hover:border-[#141518]/30 hover:bg-white hover:shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  <span className="block text-xs font-semibold leading-snug text-[#141518]">
                    {preset.title}
                  </span>
                  <span className="mt-2 inline-flex items-center gap-1.5 font-mono text-[10px] text-[#767982]">
                    <span className="rounded bg-[#ECEAE4] px-1.5 py-0.5 text-[#4B4E57]">
                      {preset.relationshipType}
                    </span>
                    <span>1-click</span>
                  </span>
                </button>
              ))}
            </div>

            <form
              onSubmit={submitCustom}
              className="mt-5 space-y-3.5 border-t border-black/[0.07] pt-4"
            >
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#767982]">
                Custom Signal
              </h3>

              <div className={`grid gap-3 ${isFileModified ? 'sm:grid-cols-1' : 'sm:grid-cols-2'}`}>
                <label className="space-y-1 text-xs font-medium text-[#4B4E57]">
                  Signal type
                  <select
                    value={signalType}
                    onChange={(event) => {
                      const value = event.target.value as AmbientSignalType;
                      setSignalType(value);
                      setRelationshipType(defaultRelationship(value));
                    }}
                    disabled={busy}
                    className="w-full rounded-lg border border-black/12 bg-[#FAF9F6] px-2.5 py-2 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                  >
                    <option value="email_feedback">Incoming email / feedback</option>
                    <option value="file_modified">File modified (updates in place)</option>
                    <option value="task_blocker">Task blocker</option>
                    <option value="calendar_invite">Calendar invite</option>
                    <option value="note_feedback">Note / review item</option>
                  </select>
                </label>

                {!isFileModified && (
                  <label className="space-y-1 text-xs font-medium text-[#4B4E57]">
                    Relationship
                    <select
                      value={relationshipType}
                      onChange={(event) =>
                        setRelationshipType(event.target.value as RelationshipType)
                      }
                      disabled={busy}
                      className="w-full rounded-lg border border-black/12 bg-[#FAF9F6] px-2.5 py-2 text-xs font-mono text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                    >
                      {RELATIONSHIPS.map((relationship) => (
                        <option key={relationship} value={relationship}>
                          {relationship}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {!isFileModified && (
                <label className="block space-y-1 text-xs font-medium text-[#4B4E57]">
                  Title
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={140}
                    required
                    disabled={busy}
                    placeholder="A short event, file, task, or note title"
                    className="w-full rounded-lg border border-black/12 bg-[#FAF9F6] px-3 py-2 text-sm text-[#141518] placeholder:text-[#9A9DA6] focus:border-[#141518] focus:bg-white focus:outline-none"
                  />
                </label>
              )}

              <label className="block space-y-1 text-xs font-medium text-[#4B4E57]">
                {isFileModified ? 'Update note' : 'Context'}
                <textarea
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  maxLength={2000}
                  required
                  disabled={busy}
                  rows={3}
                  placeholder={
                    isFileModified
                      ? 'What did you update? (Bumps modifiedAt on the selected Document in Relate)'
                      : 'What changed and why does it matter before the meeting?'
                  }
                  className="w-full resize-y rounded-lg border border-black/12 bg-[#FAF9F6] px-3 py-2 text-sm text-[#141518] placeholder:text-[#9A9DA6] focus:border-[#141518] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#4B4E57]">
                {isFileModified ? 'Document to update in place' : 'Connect to'}
                <select
                  value={targetNodeId}
                  onChange={(event) => setTargetNodeId(event.target.value)}
                  disabled={busy}
                  className="w-full rounded-lg border border-black/12 bg-[#FAF9F6] px-2.5 py-2 text-xs text-[#141518] focus:border-[#141518] focus:bg-white focus:outline-none"
                >
                  <option value="">Choose automatically</option>
                  {(isFileModified ? nodes.filter((n) => n.label === 'Document') : nodes).map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.label}: {node.title}
                    </option>
                  ))}
                </select>
              </label>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <p className="font-mono text-[10px] text-[#767982]">
                  {busy
                    ? 'Writing to Relate…'
                    : 'Scenario: ' + (scenarioName ?? scenarioId)}
                </p>
                <button
                  type="submit"
                  disabled={busy || (!isFileModified && !title.trim()) || !content.trim()}
                  className="rounded-full bg-[#141518] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A2C32] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  {busy ? 'Saving…' : isFileModified ? 'Update Document' : 'Save Signal'}
                </button>
              </div>
            </form>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
