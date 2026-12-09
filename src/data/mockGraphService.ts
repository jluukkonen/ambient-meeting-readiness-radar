/**
 * Ambient — Local-First Context Graph Service (Cypher Property Graph Mirror)
 *
 * All graph nodes, relationships, proactive nudge triggers, and context query
 * helpers live in this single cleanly typed module so the mock layer can later
 * be swapped out for a live Relate / Cypher property graph backend without
 * rewriting UI components.
 */

export type ScenarioId = 'presentation_prep' | 'normal_workday';

export type NodeLabel = 'Event' | 'Document' | 'Person' | 'Task' | 'Project';

export type RelationshipType =
  | 'PREPARES_FOR'
  | 'ATTENDS'
  | 'BLOCKS'
  | 'MENTIONS'
  | 'NEEDS_REVIEW'
  | 'AUTHORED_BY'
  | 'WORKS_ON';

export type ExtractionType = 'explicit' | 'extracted' | 'inferred';

export type ResolutionActionType =
  | 'mark_deck_updated'
  | 'mark_task_done'
  | 'acknowledge';

export type PriorityLevel = 'High' | 'Medium' | 'Low';

export interface GraphNode {
  id: string;
  label: NodeLabel;
  title: string;
  subtitle: string;
  /** Default 2D layout coordinates in the 760x480 SVG viewport */
  x: number;
  y: number;
  properties: Record<string, string | number | boolean>;
}

export interface GraphRelationship {
  id: string;
  source: string;
  target: string;
  type: RelationshipType;
  properties: {
    since?: string;
    confidence?: number;
    weight?: string;
    note?: string;
    sourceFile?: string;
    provenance?: ExtractionType;
  };
}

export interface PathTraceStep {
  nodeId: string;
  nodeLabel: NodeLabel;
  nodeTitle: string;
  viaRelationship?: RelationshipType;
}

export interface EvidenceItem {
  label: string;
  detail: string;
  sourceFile: string;
  timestamp?: string;
  provenance: ExtractionType;
  nodeId?: string;
}

export interface ResolutionAction {
  type: ResolutionActionType;
  label: string;
  targetNodeId: string;
}

export interface ProactiveNudge {
  id: string;
  scenarioId: ScenarioId;
  priority: PriorityLevel;
  title: string;
  suggestion: string;
  detectedAt: string;
  primaryNodeId: string;
  meetingId?: string;
  meetingTitle?: string;
  relatedNodeIds: string[];
  relatedEdgeIds: string[];
  pathTraceSummary: string;
  pathTraceSteps: PathTraceStep[];
  cypherPattern: string;
  suggestedQuestion: string;
  evidence?: EvidenceItem[];
  resolutionAction?: ResolutionAction;
}

export interface GraphNeighborhood {
  centerNode: GraphNode;
  connectedNodes: GraphNode[];
  relationships: GraphRelationship[];
  allNodes: GraphNode[];
  allRelationships: GraphRelationship[];
}

export interface ContextQueryResult {
  answer: string;
  source: 'gemini' | 'local-graph';
  referencedNodeIds: string[];
  cypherExecuted: string;
  timestamp: string;
  model?: string;
  actionsTaken?: string[];
}

export type AmbientSignalType =
  | 'email_feedback'
  | 'file_modified'
  | 'task_blocker'
  | 'calendar_invite'
  | 'note_feedback';

export interface GraphData {
  nodes: GraphNode[];
  relationships: GraphRelationship[];
}

export interface AmbientSignalInput {
  scenarioId: ScenarioId;
  signalType: AmbientSignalType;
  title: string;
  content: string;
  targetNodeId?: string;
  relationshipType?: RelationshipType;
}

export interface AmbientResolveInput {
  scenarioId: ScenarioId;
  nudgeId: string;
  actionType: ResolutionActionType;
  targetNodeId: string;
  note?: string;
}

export interface AmbientMutationResult {
  graph: GraphData;
  nudges: ProactiveNudge[];
  createdNode?: GraphNode;
  updatedNode?: GraphNode;
  createdRelationship?: GraphRelationship;
  nodeCount?: number;
  relationshipCount?: number;
}

export interface AmbientScanResult {
  scannedFiles: string[];
  addedOrUpdatedNodes: number;
  addedOrUpdatedEdges: number;
  graph: GraphData;
  nudges: ProactiveNudge[];
}

export interface RelateHealthStatus {
  ok: boolean;
  relate?: { available: boolean; version?: string; error?: string };
  database?: {
    available: boolean;
    path?: string;
    nodeCount?: number;
    relationshipCount?: number;
    error?: string;
  };
}

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortLabel: string;
  description: string;
  activeContextSummary: string;
  starterChips: string[];
  nodes: GraphNode[];
  relationships: GraphRelationship[];
  nudges: ProactiveNudge[];
}

const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  presentation_prep: {
    id: 'presentation_prep',
    name: 'Presentation Tomorrow (Active Prep)',
    shortLabel: 'Presentation Tomorrow',
    description:
      'High-urgency preparation state 18 hours before the Q4 Executive Pitch & Design Review.',
    activeContextSummary:
      '8 local entities · 9 active relationships · 4 proactive triggers detected',
    starterChips: [
      'What needs my attention before tomorrow?',
      'Why is the pitch deck flagged?',
      'Summarize everything connected to Sarah',
      'Which open tasks block the Q4 Executive Pitch?',
    ],
    nodes: [
      {
        id: 'evt_pitch',
        label: 'Event',
        title: 'Q4 Executive Pitch',
        subtitle: 'Tomorrow, 09:30 AM · Conf Room B',
        x: 390,
        y: 230,
        properties: {
          startsAt: '2026-12-08T09:30:00Z',
          startsIn: '15h 50m',
          location: 'Conference Room B / Hybrid',
          calendar: 'Work Primary',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          attendeeCount: 6,
          readinessState: 'At Risk',
        },
      },
      {
        id: 'doc_deck',
        label: 'Document',
        title: 'pitch_v2.pptx',
        subtitle: '~/Documents/Q4/pitch_v2.pptx',
        x: 140,
        y: 195,
        properties: {
          path: '~/Documents/Q4/pitch_v2.pptx',
          sourceFile: '~/Documents/Q4/pitch_v2.pptx',
          modifiedAt: '2026-12-03T14:12:00Z',
          lastModified: 'Dec 3, 14:12',
          slideCount: 24,
          status: 'Draft v2',
          provenance: 'explicit',
          content:
            'Q4 Executive Pitch slide deck covering Project Horizon Q4 roadmap, Slide 14 unit economics, and p99 latency targets.',
          checksum: 'sha256:8f91b4c',
        },
      },
      {
        id: 'per_sarah',
        label: 'Person',
        title: 'Sarah Chen',
        subtitle: 'VP Product · Key Stakeholder',
        x: 390,
        y: 68,
        properties: {
          role: 'VP of Product',
          organization: 'Core Platform',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          lastInteraction: '6 hours ago via Local Notes',
          attendanceRole: 'Decision Maker',
        },
      },
      {
        id: 'doc_feedback',
        label: 'Document',
        title: 'Sarah Feedback Note.md',
        subtitle: '~/Vault/Notes/Sarah Feedback Note.md',
        x: 140,
        y: 68,
        properties: {
          path: '~/Vault/Notes/Sarah Feedback Note.md',
          sourceFile: '~/Vault/Notes/Sarah Feedback Note.md',
          modifiedAt: '2026-12-06T11:20:00Z',
          lastModified: 'Dec 6, 11:20',
          wordCount: 340,
          provenance: 'explicit',
          keyExcerpt: 'Revise Slide 14 unit economics & latency benchmarks',
          content:
            'Author: Sarah Chen. Revise Slide 14 unit economics and verify Q4 p99 latency benchmarks in pitch_v2.pptx before tomorrow morning.',
        },
      },
      {
        id: 'evt_design_rev',
        label: 'Event',
        title: 'Design Review Sync',
        subtitle: 'Tomorrow, 11:30 AM · Studio 3',
        x: 625,
        y: 115,
        properties: {
          startsAt: '2026-12-08T11:30:00Z',
          startsIn: '18h 00m',
          location: 'Studio 3',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          agendaAttached: false,
          lead: 'Marcus Vance',
        },
      },
      {
        id: 'doc_agenda',
        label: 'Document',
        title: 'design_review_agenda.md',
        subtitle: '~/Vault/Notes/design_review_agenda.md',
        x: 625,
        y: 265,
        properties: {
          path: '~/Vault/Notes/design_review_agenda.md',
          sourceFile: '~/Vault/Notes/design_review_agenda.md',
          modifiedAt: '2026-12-02T10:00:00Z',
          lastModified: 'Dec 2, 10:00',
          wordCount: 18,
          provenance: 'explicit',
          status: 'Draft Stub (Empty Sections)',
          content: 'Design Review Sync agenda draft stub — sections TBD.',
        },
      },
      {
        id: 'tsk_benchmarks',
        label: 'Task',
        title: 'Verify Q4 Latency Benchmarks',
        subtitle: 'Task #408 · Due Today 18:00',
        x: 140,
        y: 365,
        properties: {
          tracker: 'Local Tasks DB',
          sourceFile: '~/Vault/Tasks/q4_tasks.md',
          modifiedAt: '2026-12-06T16:00:00Z',
          priority: 'High',
          status: 'In Progress',
          provenance: 'explicit',
          linkedSlide: 'Slide 14',
          content:
            'Run and verify Q4 p99 latency benchmarks required for Slide 14 of pitch_v2.pptx and Project Horizon Q4 sign-off.',
        },
      },
      {
        id: 'prj_horizon',
        label: 'Project',
        title: 'Project Horizon Q4',
        subtitle: 'Initiative · Q4 Roadmap',
        x: 470,
        y: 380,
        properties: {
          code: 'PRJ-HZ4',
          owner: 'Sarah Chen',
          sourceFile: '~/Vault/Projects/horizon_q4.md',
          provenance: 'explicit',
          openTasks: 3,
          targetMilestone: 'Executive Sign-off Dec 8',
          content: 'Project Horizon Q4 executive roadmap and milestone deliverables.',
        },
      },
    ],
    relationships: [
      {
        id: 'rel_1',
        source: 'doc_deck',
        target: 'evt_pitch',
        type: 'PREPARES_FOR',
        properties: {
          since: 'Nov 28',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          note: 'Primary presentation artifact attached to invite',
        },
      },
      {
        id: 'rel_2',
        source: 'per_sarah',
        target: 'evt_pitch',
        type: 'ATTENDS',
        properties: {
          since: 'Nov 20',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          note: 'Required reviewer & executive sponsor',
        },
      },
      {
        id: 'rel_3',
        source: 'doc_feedback',
        target: 'per_sarah',
        type: 'AUTHORED_BY',
        properties: {
          since: 'Dec 6, 11:20',
          sourceFile: '~/Vault/Notes/Sarah Feedback Note.md',
          provenance: 'explicit',
          note: 'Authored by Sarah Chen during 1:1 pitch review',
        },
      },
      {
        id: 'rel_4',
        source: 'doc_feedback',
        target: 'doc_deck',
        type: 'NEEDS_REVIEW',
        properties: {
          since: 'Dec 6, 11:20',
          sourceFile: '~/Vault/Notes/Sarah Feedback Note.md',
          provenance: 'extracted',
          note: 'Feedback note modified 69h after pitch_v2.pptx last save',
        },
      },
      {
        id: 'rel_5',
        source: 'tsk_benchmarks',
        target: 'evt_pitch',
        type: 'BLOCKS',
        properties: {
          since: 'Dec 2',
          sourceFile: '~/Vault/Tasks/q4_tasks.md',
          provenance: 'explicit',
          note: 'Slide 14 numbers depend on benchmark validation',
        },
      },
      {
        id: 'rel_6',
        source: 'tsk_benchmarks',
        target: 'doc_feedback',
        type: 'MENTIONS',
        properties: {
          since: 'Dec 7, 11:25',
          sourceFile: '~/Vault/Tasks/q4_tasks.md',
          provenance: 'inferred',
          note: 'References Sarah Chen question on p99 latency',
        },
      },
      {
        id: 'rel_7',
        source: 'doc_agenda',
        target: 'evt_design_rev',
        type: 'PREPARES_FOR',
        properties: {
          since: 'Nov 30',
          sourceFile: '~/Vault/Notes/design_review_agenda.md',
          provenance: 'explicit',
          note: 'Linked note has only 18 words (missing agenda items)',
        },
      },
      {
        id: 'rel_8',
        source: 'prj_horizon',
        target: 'evt_pitch',
        type: 'PREPARES_FOR',
        properties: {
          since: 'Oct 15',
          sourceFile: '~/Vault/Projects/horizon_q4.md',
          provenance: 'explicit',
          note: 'Q4 milestone review scope',
        },
      },
      {
        id: 'rel_9',
        source: 'tsk_benchmarks',
        target: 'prj_horizon',
        type: 'BLOCKS',
        properties: {
          since: 'Dec 2',
          sourceFile: '~/Vault/Tasks/q4_tasks.md',
          provenance: 'explicit',
          note: 'Open blocker ahead of executive sign-off',
        },
      },
    ],
    nudges: [
      {
        id: 'nudge_deck_stale',
        scenarioId: 'presentation_prep',
        priority: 'High',
        title: "Q4 Pitch Deck hasn't been updated since Sarah's feedback",
        suggestion:
          'pitch_v2.pptx was last saved 3 days ago, while Sarah Feedback Note.md added Slide 14 revisions 6 hours ago.',
        detectedAt: '12m ago',
        primaryNodeId: 'doc_deck',
        relatedNodeIds: ['evt_pitch', 'per_sarah', 'doc_feedback', 'doc_deck'],
        relatedEdgeIds: ['rel_1', 'rel_2', 'rel_3', 'rel_4'],
        pathTraceSummary:
          'Event: Q4 Executive Pitch -> Attendee: Sarah Chen -> Feedback Note -> File: pitch_v2.pptx',
        pathTraceSteps: [
          {
            nodeId: 'evt_pitch',
            nodeLabel: 'Event',
            nodeTitle: 'Q4 Executive Pitch',
            viaRelationship: 'ATTENDS',
          },
          {
            nodeId: 'per_sarah',
            nodeLabel: 'Person',
            nodeTitle: 'Sarah Chen',
            viaRelationship: 'MENTIONS',
          },
          {
            nodeId: 'doc_feedback',
            nodeLabel: 'Document',
            nodeTitle: 'Sarah Feedback Note.md',
            viaRelationship: 'NEEDS_REVIEW',
          },
          {
            nodeId: 'doc_deck',
            nodeLabel: 'Document',
            nodeTitle: 'pitch_v2.pptx',
          },
        ],
        cypherPattern:
          'MATCH (event:Event)<-[:ATTENDS]-(person:Person)<-[:AUTHORED_BY|MENTIONS]-(feedback:Document)-[:NEEDS_REVIEW]->(deck:Document)-[:PREPARES_FOR]->(event) WHERE feedback.modifiedAt > deck.modifiedAt RETURN deck, feedback, person, event',
        suggestedQuestion:
          'Why is the pitch deck flagged and what specific changes did Sarah request?',
      },
      {
        id: 'nudge_open_tasks',
        scenarioId: 'presentation_prep',
        priority: 'High',
        title: "3 open tasks linked to tomorrow's demo & Slide 14 metrics",
        suggestion:
          'Task #408 (Verify Q4 Latency Benchmarks) is still unverified and directly blocks Q4 Executive Pitch.',
        detectedAt: '28m ago',
        primaryNodeId: 'tsk_benchmarks',
        relatedNodeIds: ['tsk_benchmarks', 'evt_pitch', 'prj_horizon', 'doc_feedback'],
        relatedEdgeIds: ['rel_5', 'rel_6', 'rel_8', 'rel_9'],
        pathTraceSummary:
          'Project: Horizon Q4 -> Task: Verify Q4 Latency Benchmarks -> BLOCKS -> Event: Q4 Executive Pitch',
        pathTraceSteps: [
          {
            nodeId: 'prj_horizon',
            nodeLabel: 'Project',
            nodeTitle: 'Project Horizon Q4',
            viaRelationship: 'BLOCKS',
          },
          {
            nodeId: 'tsk_benchmarks',
            nodeLabel: 'Task',
            nodeTitle: 'Verify Q4 Latency Benchmarks',
            viaRelationship: 'BLOCKS',
          },
          {
            nodeId: 'evt_pitch',
            nodeLabel: 'Event',
            nodeTitle: 'Q4 Executive Pitch',
          },
        ],
        cypherPattern:
          'MATCH (p:Project)<-[:BLOCKS]-(t:Task)-[:BLOCKS]->(e:Event) WHERE t.status <> "Done" RETURN t, p, e',
        suggestedQuestion:
          'Which open tasks block the Q4 Executive Pitch and how do they connect to Sarah?',
      },
      {
        id: 'nudge_design_agenda',
        scenarioId: 'presentation_prep',
        priority: 'Medium',
        title: 'Design Review in 18h is missing agenda notes',
        suggestion:
          'design_review_agenda.md is linked to tomorrow’s 11:30 AM sync but contains only an 18-word stub.',
        detectedAt: '1h ago',
        primaryNodeId: 'evt_design_rev',
        relatedNodeIds: ['evt_design_rev', 'doc_agenda'],
        relatedEdgeIds: ['rel_7'],
        pathTraceSummary:
          'Event: Design Review Sync <- PREPARES_FOR <- Document: design_review_agenda.md (18 words)',
        pathTraceSteps: [
          {
            nodeId: 'evt_design_rev',
            nodeLabel: 'Event',
            nodeTitle: 'Design Review Sync',
            viaRelationship: 'PREPARES_FOR',
          },
          {
            nodeId: 'doc_agenda',
            nodeLabel: 'Document',
            nodeTitle: 'design_review_agenda.md',
          },
        ],
        cypherPattern:
          'MATCH (d:Document)-[:PREPARES_FOR]->(e:Event) WHERE e.startsWithinHours <= 24 AND d.wordCount < 30 RETURN e, d',
        suggestedQuestion:
          'What is missing for the Design Review Sync tomorrow?',
      },
      {
        id: 'nudge_sarah_alignment',
        scenarioId: 'presentation_prep',
        priority: 'Low',
        title: 'Sarah Chen owns Project Horizon Q4 and attends tomorrow’s pitch',
        suggestion:
          'Review her unit economics comments in Sarah Feedback Note.md before 09:30 AM tomorrow.',
        detectedAt: '2h ago',
        primaryNodeId: 'per_sarah',
        relatedNodeIds: ['per_sarah', 'evt_pitch', 'doc_feedback', 'prj_horizon'],
        relatedEdgeIds: ['rel_2', 'rel_3', 'rel_8'],
        pathTraceSummary:
          'Person: Sarah Chen -> ATTENDS -> Event: Q4 Executive Pitch <- PREPARES_FOR <- Project: Horizon Q4',
        pathTraceSteps: [
          {
            nodeId: 'per_sarah',
            nodeLabel: 'Person',
            nodeTitle: 'Sarah Chen',
            viaRelationship: 'ATTENDS',
          },
          {
            nodeId: 'evt_pitch',
            nodeLabel: 'Event',
            nodeTitle: 'Q4 Executive Pitch',
            viaRelationship: 'PREPARES_FOR',
          },
          {
            nodeId: 'prj_horizon',
            nodeLabel: 'Project',
            nodeTitle: 'Project Horizon Q4',
          },
        ],
        cypherPattern:
          'MATCH (p:Person)-[:ATTENDS]->(e:Event)<-[:PREPARES_FOR]-(prj:Project) WHERE prj.owner = p.title RETURN p, e, prj',
        suggestedQuestion: 'Summarize everything connected to Sarah',
      },
    ],
  },

  normal_workday: {
    id: 'normal_workday',
    name: 'Normal Workday (Deep Focus & Maintenance)',
    shortLabel: 'Normal Workday',
    description:
      'Steady engineering workday focused on local graph indexing, PR reviews, and weekly 1:1 notes.',
    activeContextSummary:
      '7 local entities · 7 active relationships · 3 proactive triggers detected',
    starterChips: [
      'What needs my attention today?',
      'Why is PR #142 flagged as a blocker?',
      'Summarize everything connected to Alex Rivera',
      'What notes prepare for the Weekly Architecture Sync?',
    ],
    nodes: [
      {
        id: 'prj_relate',
        label: 'Project',
        title: 'Relate Local Engine',
        subtitle: 'Core Storage · v0.9 Milestone',
        x: 380,
        y: 225,
        properties: {
          code: 'REL-CORE',
          branch: 'feat/cypher-index',
          sourceFile: '~/Vault/Projects/relate_engine.md',
          provenance: 'explicit',
          openTasks: 2,
          health: 'Nominal',
          content: 'Relate Local Engine core storage and v0.9 release milestone.',
        },
      },
      {
        id: 'tsk_pr142',
        label: 'Task',
        title: 'Review PR #142 (WAL Compaction)',
        subtitle: 'Task #512 · Assigned by Alex',
        x: 165,
        y: 130,
        properties: {
          tracker: 'Local Git Queue',
          sourceFile: '~/Vault/Tasks/storage_queue.md',
          modifiedAt: '2026-12-06T14:00:00Z',
          priority: 'High',
          status: 'Open',
          provenance: 'explicit',
          waitingDuration: '26 hours',
          linesChanged: '+412 / -89',
          content: 'Review WAL compaction PR #142 blocking Cypher schema migration and Relate Local Engine v0.9.',
        },
      },
      {
        id: 'per_alex',
        label: 'Person',
        title: 'Alex Rivera',
        subtitle: 'Staff Systems Engineer',
        x: 380,
        y: 75,
        properties: {
          role: 'Staff Systems Engineer',
          team: 'Storage Engine',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          lastInteraction: 'Yesterday, 16:40',
        },
      },
      {
        id: 'doc_rfc',
        label: 'Document',
        title: 'rfc_09_local_graph.md',
        subtitle: '~/Vault/Specs/rfc_09_local_graph.md',
        x: 165,
        y: 315,
        properties: {
          path: '~/Vault/Specs/rfc_09_local_graph.md',
          sourceFile: '~/Vault/Specs/rfc_09_local_graph.md',
          modifiedAt: '2026-12-04T11:00:00Z',
          lastModified: 'Dec 4, 11:00',
          openComments: 3,
          provenance: 'explicit',
          status: 'Needs Benchmark Section',
          content: 'RFC-09 local embedded property graph storage specification and WAL benchmark section.',
        },
      },
      {
        id: 'evt_arch_sync',
        label: 'Event',
        title: 'Weekly Architecture Sync',
        subtitle: 'Today, 15:00 PM · Room 4A',
        x: 595,
        y: 145,
        properties: {
          startsAt: '2026-12-07T15:00:00Z',
          startsIn: '4h 20m',
          location: 'Room 4A',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          recurring: true,
          attendeeCount: 4,
        },
      },
      {
        id: 'doc_1on1',
        label: 'Document',
        title: 'alex_sync_notes.md',
        subtitle: '~/Vault/Notes/alex_sync_notes.md',
        x: 595,
        y: 315,
        properties: {
          path: '~/Vault/Notes/alex_sync_notes.md',
          sourceFile: '~/Vault/Notes/alex_sync_notes.md',
          modifiedAt: '2026-12-06T17:05:00Z',
          lastModified: 'Dec 6, 17:05',
          actionItems: 2,
          provenance: 'explicit',
          topic: 'WAL memory overhead & zero-copy parser',
          content: 'Author: Alex Rivera. Action items: transfer WAL memory overhead and zero-copy parser benchmarks into rfc_09_local_graph.md before Weekly Architecture Sync.',
        },
      },
      {
        id: 'tsk_migration',
        label: 'Task',
        title: 'Finalize Cypher Schema Migration',
        subtitle: 'Task #519 · Due Friday',
        x: 380,
        y: 390,
        properties: {
          tracker: 'Local Tasks DB',
          sourceFile: '~/Vault/Tasks/storage_queue.md',
          modifiedAt: '2026-12-06T15:30:00Z',
          priority: 'Medium',
          provenance: 'explicit',
          status: 'Blocked by PR #142',
          content: 'Finalize Cypher schema migration once PR #142 WAL compaction lands.',
        },
      },
    ],
    relationships: [
      {
        id: 'nw_rel_1',
        source: 'tsk_pr142',
        target: 'prj_relate',
        type: 'BLOCKS',
        properties: {
          since: 'Dec 6, 14:00',
          sourceFile: '~/Vault/Tasks/storage_queue.md',
          provenance: 'explicit',
          note: 'WAL compaction patch awaits sign-off',
        },
      },
      {
        id: 'nw_rel_2',
        source: 'tsk_pr142',
        target: 'tsk_migration',
        type: 'BLOCKS',
        properties: {
          since: 'Dec 6, 15:30',
          sourceFile: '~/Vault/Tasks/storage_queue.md',
          provenance: 'explicit',
          note: 'Schema migration depends on new WAL format',
        },
      },
      {
        id: 'nw_rel_3',
        source: 'doc_1on1',
        target: 'per_alex',
        type: 'AUTHORED_BY',
        properties: {
          since: 'Dec 6, 17:05',
          sourceFile: '~/Vault/Notes/alex_sync_notes.md',
          provenance: 'explicit',
          note: 'Pairing notes authored with Alex Rivera',
        },
      },
      {
        id: 'nw_rel_4',
        source: 'per_alex',
        target: 'evt_arch_sync',
        type: 'ATTENDS',
        properties: {
          since: 'Recurring',
          sourceFile: '~/Calendar/work_primary.ics',
          provenance: 'explicit',
          note: 'Co-presenter for storage engine update',
        },
      },
      {
        id: 'nw_rel_5',
        source: 'doc_rfc',
        target: 'evt_arch_sync',
        type: 'PREPARES_FOR',
        properties: {
          since: 'Dec 4',
          sourceFile: '~/Vault/Specs/rfc_09_local_graph.md',
          provenance: 'explicit',
          note: 'RFC scheduled for 15:00 PM architecture walkthrough',
        },
      },
      {
        id: 'nw_rel_6',
        source: 'doc_1on1',
        target: 'doc_rfc',
        type: 'NEEDS_REVIEW',
        properties: {
          since: 'Dec 6, 17:05',
          sourceFile: '~/Vault/Notes/alex_sync_notes.md',
          provenance: 'extracted',
          note: 'Action item: transfer memory overhead notes into RFC-09',
        },
      },
      {
        id: 'nw_rel_7',
        source: 'tsk_migration',
        target: 'prj_relate',
        type: 'PREPARES_FOR',
        properties: {
          since: 'Dec 1',
          sourceFile: '~/Vault/Tasks/storage_queue.md',
          provenance: 'explicit',
          note: 'Required for v0.9 local release',
        },
      },
    ],
    nudges: [
      {
        id: 'nudge_pr142_blocker',
        scenarioId: 'normal_workday',
        priority: 'High',
        title: 'PR #142 (WAL Compaction) has been waiting 26h and blocks Schema Migration',
        suggestion:
          'Alex Rivera’s WAL patch blocks both Task #519 (Cypher Schema Migration) and the Relate v0.9 milestone.',
        detectedAt: '19m ago',
        primaryNodeId: 'tsk_pr142',
        relatedNodeIds: ['tsk_pr142', 'tsk_migration', 'prj_relate', 'per_alex'],
        relatedEdgeIds: ['nw_rel_1', 'nw_rel_2'],
        pathTraceSummary:
          'Task: Review PR #142 -> BLOCKS -> Task: Finalize Cypher Schema Migration -> PREPARES_FOR -> Project: Relate Local Engine',
        pathTraceSteps: [
          {
            nodeId: 'tsk_pr142',
            nodeLabel: 'Task',
            nodeTitle: 'Review PR #142 (WAL Compaction)',
            viaRelationship: 'BLOCKS',
          },
          {
            nodeId: 'tsk_migration',
            nodeLabel: 'Task',
            nodeTitle: 'Finalize Cypher Schema Migration',
            viaRelationship: 'PREPARES_FOR',
          },
          {
            nodeId: 'prj_relate',
            nodeLabel: 'Project',
            nodeTitle: 'Relate Local Engine',
          },
        ],
        cypherPattern:
          'MATCH (t1:Task)-[:BLOCKS]->(t2:Task)-[:PREPARES_FOR]->(p:Project) WHERE t1.waitingHours > 24 RETURN t1, t2, p',
        suggestedQuestion:
          'Why is PR #142 flagged as a blocker and what does it impact?',
      },
      {
        id: 'nudge_rfc_sync',
        scenarioId: 'normal_workday',
        priority: 'Medium',
        title: 'RFC-09 is missing memory overhead notes ahead of 15:00 PM Architecture Sync',
        suggestion:
          'alex_sync_notes.md mentions 2 action items for rfc_09_local_graph.md before today’s Weekly Architecture Sync.',
        detectedAt: '45m ago',
        primaryNodeId: 'doc_rfc',
        relatedNodeIds: ['doc_1on1', 'doc_rfc', 'evt_arch_sync', 'per_alex'],
        relatedEdgeIds: ['nw_rel_3', 'nw_rel_5', 'nw_rel_6'],
        pathTraceSummary:
          'Document: alex_sync_notes.md -> NEEDS_REVIEW -> Document: rfc_09_local_graph.md -> PREPARES_FOR -> Event: Weekly Architecture Sync',
        pathTraceSteps: [
          {
            nodeId: 'doc_1on1',
            nodeLabel: 'Document',
            nodeTitle: 'alex_sync_notes.md',
            viaRelationship: 'NEEDS_REVIEW',
          },
          {
            nodeId: 'doc_rfc',
            nodeLabel: 'Document',
            nodeTitle: 'rfc_09_local_graph.md',
            viaRelationship: 'PREPARES_FOR',
          },
          {
            nodeId: 'evt_arch_sync',
            nodeLabel: 'Event',
            nodeTitle: 'Weekly Architecture Sync',
          },
        ],
        cypherPattern:
          'MATCH (n:Document)-[:NEEDS_REVIEW]->(s:Document)-[:PREPARES_FOR]->(e:Event) RETURN n, s, e',
        suggestedQuestion:
          'What notes prepare for the Weekly Architecture Sync?',
      },
      {
        id: 'nudge_alex_context',
        scenarioId: 'normal_workday',
        priority: 'Low',
        title: 'Alex Rivera co-presents at 15:00 PM with 2 linked items in your vault',
        suggestion:
          'Inspect connected context across alex_sync_notes.md and Review PR #142 before the sync.',
        detectedAt: '2h ago',
        primaryNodeId: 'per_alex',
        relatedNodeIds: ['per_alex', 'doc_1on1', 'evt_arch_sync'],
        relatedEdgeIds: ['nw_rel_3', 'nw_rel_4'],
        pathTraceSummary:
          'Document: alex_sync_notes.md -> MENTIONS -> Person: Alex Rivera -> ATTENDS -> Event: Weekly Architecture Sync',
        pathTraceSteps: [
          {
            nodeId: 'doc_1on1',
            nodeLabel: 'Document',
            nodeTitle: 'alex_sync_notes.md',
            viaRelationship: 'MENTIONS',
          },
          {
            nodeId: 'per_alex',
            nodeLabel: 'Person',
            nodeTitle: 'Alex Rivera',
            viaRelationship: 'ATTENDS',
          },
          {
            nodeId: 'evt_arch_sync',
            nodeLabel: 'Event',
            nodeTitle: 'Weekly Architecture Sync',
          },
        ],
        cypherPattern:
          'MATCH (d:Document)-[:MENTIONS]->(p:Person)-[:ATTENDS]->(e:Event) RETURN d, p, e',
        suggestedQuestion: 'Summarize everything connected to Alex Rivera',
      },
    ],
  },
};

let currentScenarioId: ScenarioId = 'presentation_prep';

export function getActiveScenarioId(): ScenarioId {
  return currentScenarioId;
}

export function setActiveScenarioId(scenarioId: ScenarioId): void {
  if (SCENARIOS[scenarioId]) {
    currentScenarioId = scenarioId;
  }
}

export function getScenarios(): ScenarioDefinition[] {
  return Object.values(SCENARIOS);
}

export function getScenarioDefinition(
  scenarioId: ScenarioId = currentScenarioId
): ScenarioDefinition {
  return SCENARIOS[scenarioId] ?? SCENARIOS.presentation_prep;
}

/**
 * Decoupled async interface: returns proactive nudges for the active scenario.
 */
function getMockGraphData(scenarioId: ScenarioId): GraphData {
  const scenario = getScenarioDefinition(scenarioId);
  return {
    nodes: scenario.nodes.map((node) => ({
      ...node,
      properties: { ...node.properties },
    })),
    relationships: scenario.relationships.map((relationship) => ({
      ...relationship,
      properties: { ...relationship.properties },
    })),
  };
}

/** Loads the persisted Relate graph in browsers and the canonical mock offline. */
export async function getGraphData(
  scenarioId: ScenarioId = currentScenarioId
): Promise<GraphData> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return getMockGraphData(scenarioId);
  }

  try {
    const response = await fetch('/api/graph/' + encodeURIComponent(scenarioId));
    if (!response.ok) throw new Error('Graph endpoint returned ' + response.status);
    const data = (await response.json()) as Partial<GraphData>;
    if (!Array.isArray(data.nodes) || !Array.isArray(data.relationships)) {
      throw new Error('Graph endpoint returned an invalid graph.');
    }
    return data as GraphData;
  } catch {
    return getMockGraphData(scenarioId);
  }
}

/**
 * Fetches live nudges in browsers. Node-based previews and failed requests use
 * the canonical mock list so offline development remains usable.
 */
export async function getNudges(
  scenarioId: ScenarioId = currentScenarioId
): Promise<ProactiveNudge[]> {
  const scenario = getScenarioDefinition(scenarioId);

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const response = await fetch('/api/nudges/' + encodeURIComponent(scenarioId));
      if (!response.ok) throw new Error('Nudge endpoint returned ' + response.status);
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error('Nudge endpoint returned invalid data.');
      return data as ProactiveNudge[];
    } catch {
      // Static previews can still use the mock nudges when the API is offline.
    }
  }

  return scenario.nudges.map((nudge) => ({
    ...nudge,
    relatedNodeIds: [...nudge.relatedNodeIds],
    relatedEdgeIds: [...nudge.relatedEdgeIds],
    pathTraceSteps: nudge.pathTraceSteps.map((step) => ({ ...step })),
  }));
}

/**
 * Returns the selected node's 1-hop neighborhood from the live graph when
 * available, with an optional already-loaded graph to avoid duplicate fetches.
 */
export async function getGraphNeighborhood(
  nodeId: string,
  scenarioId: ScenarioId = currentScenarioId,
  loadedGraph?: GraphData
): Promise<GraphNeighborhood> {
  const graph = loadedGraph ?? (await getGraphData(scenarioId));
  const centerNode =
    graph.nodes.find((node) => node.id === nodeId) ?? graph.nodes[0];

  if (!centerNode) {
    const fallbackGraph = getMockGraphData(scenarioId);
    const fallbackNode = fallbackGraph.nodes[0];
    return {
      centerNode: fallbackNode,
      connectedNodes: [],
      relationships: [],
      allNodes: fallbackGraph.nodes,
      allRelationships: fallbackGraph.relationships,
    };
  }

  const incidentRelationships = graph.relationships.filter(
    (relationship) =>
      relationship.source === centerNode.id || relationship.target === centerNode.id
  );
  const neighborIds = new Set<string>();
  for (const relationship of incidentRelationships) {
    if (relationship.source !== centerNode.id) neighborIds.add(relationship.source);
    if (relationship.target !== centerNode.id) neighborIds.add(relationship.target);
  }

  return {
    centerNode,
    connectedNodes: graph.nodes.filter((node) => neighborIds.has(node.id)),
    relationships: incidentRelationships,
    allNodes: graph.nodes,
    allRelationships: graph.relationships,
  };
}

export async function ingestAmbientSignal(
  signal: AmbientSignalInput
): Promise<AmbientMutationResult> {
  const response = await fetch('/api/ambient/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signal),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Ambient signal could not be saved.');
  }
  return (await response.json()) as AmbientMutationResult;
}

export async function resetAmbientDemoGraph(
  scenarioId: ScenarioId
): Promise<AmbientMutationResult> {
  const response = await fetch('/api/ambient/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenarioId }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'The demo graph could not be reset.');
  }
  return (await response.json()) as AmbientMutationResult;
}

export async function scanLocalWorkspace(
  scenarioId: ScenarioId,
  workspacePath?: string
): Promise<AmbientScanResult> {
  const response = await fetch('/api/ambient/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenarioId, workspacePath }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Local workspace scan failed.');
  }
  return (await response.json()) as AmbientScanResult;
}

export async function resolveAmbientRisk(
  input: AmbientResolveInput
): Promise<AmbientMutationResult> {
  const response = await fetch('/api/ambient/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not record resolution in Relate.');
  }
  return (await response.json()) as AmbientMutationResult;
}

export interface PersonalProjectSummary {
  id: string;
  title: string;
  description: string;
  watchedPeople: Array<{ id: string; name: string; email?: string }>;
}

export interface PersonalStateResponse {
  graph: GraphData;
  nudges: ProactiveNudge[];
  projects: PersonalProjectSummary[];
  dbPath: string;
}

export interface PersonalCapturePayload {
  text?: string;
  file?: {
    name: string;
    mimeType?: string;
    size?: number;
    lastModified?: string;
    textContent?: string;
    base64Content?: string;
  };
  projectId?: string;
  eventId?: string;
}

export interface AiProviderStatus {
  provider: 'ollama' | 'local-graph';
  model?: string;
  availableModels: string[];
  ollamaReachable: boolean;
  vaultRoot: string;
}

export interface TriageProposal {
  kind: 'email' | 'file' | 'task' | 'idea' | 'note';
  title: string;
  summary: string;
  reasoning: string;
  suggestedProjectId?: string;
  suggestedProjectTitle?: string;
  createNewProjectTitle?: string;
  suggestedEventId?: string;
  suggestedEventTitle?: string;
  suggestedFolder: string;
  suggestedTasks: string[];
  senderName?: string;
  senderEmail?: string;
  extractedPreview?: string;
  provider: 'ollama' | 'local-graph';
  model?: string;
}

export interface CommitTriagePayload {
  text?: string;
  file?: PersonalCapturePayload['file'];
  title: string;
  kind: TriageProposal['kind'];
  projectId?: string;
  createNewProjectTitle?: string;
  eventId?: string;
  vaultFolder: string;
  tasksToCreate?: string[];
}

export interface CommitTriageResult extends PersonalStateResponse {
  summary: string;
  vaultPath?: string;
  createdTaskCount: number;
}

export interface PersonalAgentResponse extends PersonalStateResponse {
  queryResult: ContextQueryResult;
}

export interface PersonalCaptureResult extends PersonalStateResponse {
  summary: string;
  createdNodes: GraphNode[];
  linkedTargets: string[];
}

export interface PersonalSyncResult extends PersonalStateResponse {
  importedCount: number;
  summary: string;
}

export async function getPersonalState(): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/state');
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not load personal workspace.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function capturePersonalItem(
  payload: PersonalCapturePayload
): Promise<PersonalCaptureResult> {
  const response = await fetch('/api/personal/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not save item.');
  }
  return (await response.json()) as PersonalCaptureResult;
}

export async function syncPersonalCalendar(): Promise<PersonalSyncResult> {
  const response = await fetch('/api/personal/sync-calendar', { method: 'POST' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Calendar sync failed.');
  }
  return (await response.json()) as PersonalSyncResult;
}

export async function syncPersonalMail(): Promise<PersonalSyncResult> {
  const response = await fetch('/api/personal/sync-mail', { method: 'POST' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Mail sync failed.');
  }
  return (await response.json()) as PersonalSyncResult;
}

export async function createPersonalProject(
  title: string,
  description?: string
): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not create project.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function addWatchedPerson(input: {
  name: string;
  email?: string;
  projectId: string;
}): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/watch-person', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not add person to project.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function resolvePersonalRisk(
  input: Omit<AmbientResolveInput, 'scenarioId'>
): Promise<AmbientMutationResult> {
  const response = await fetch('/api/personal/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not mark item resolved.');
  }
  return (await response.json()) as AmbientMutationResult;
}

export async function queryPersonalContext(question: string): Promise<ContextQueryResult> {
  const response = await fetch('/api/personal/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Personal graph query failed.');
  }
  return (await response.json()) as ContextQueryResult;
}

export async function clearPersonalWorkspace(): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/clear', { method: 'POST' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not clear personal workspace.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function updatePersonalItem(
  nodeId: string,
  updates: { title?: string; content?: string; status?: string; location?: string; startsAt?: string }
): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/nodes/' + encodeURIComponent(nodeId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not update item.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function deletePersonalItem(nodeId: string): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/nodes/' + encodeURIComponent(nodeId), {
    method: 'DELETE',
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not delete item.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function linkPersonalItems(input: {
  sourceId: string;
  targetId: string;
  relationshipType?: RelationshipType;
}): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not link items.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function unlinkPersonalItems(relId: string): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/links/' + encodeURIComponent(relId), {
    method: 'DELETE',
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not remove link.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function addPersonalMeeting(input: {
  title: string;
  startsAt: string;
  location?: string;
  projectId?: string;
}): Promise<PersonalStateResponse> {
  const response = await fetch('/api/personal/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not create meeting.');
  }
  return (await response.json()) as PersonalStateResponse;
}

export async function scanPersonalFolder(
  folderPath: string,
  projectId?: string
): Promise<PersonalSyncResult> {
  const response = await fetch('/api/personal/scan-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath, projectId }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not scan folder.');
  }
  return (await response.json()) as PersonalSyncResult;
}

export async function getPersonalAiStatus(): Promise<AiProviderStatus> {
  const response = await fetch('/api/personal/ai-status');
  if (!response.ok) {
    return {
      provider: 'local-graph',
      availableModels: [],
      ollamaReachable: false,
      vaultRoot: '~/AmbientVault',
    };
  }
  return (await response.json()) as AiProviderStatus;
}

export async function triagePersonalItem(
  payload: Pick<PersonalCapturePayload, 'text' | 'file'>
): Promise<TriageProposal> {
  const response = await fetch('/api/personal/triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'AI triage failed.');
  }
  return (await response.json()) as TriageProposal;
}

export async function commitPersonalTriage(
  payload: CommitTriagePayload
): Promise<CommitTriageResult> {
  const response = await fetch('/api/personal/commit-triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not file item into vault.');
  }
  return (await response.json()) as CommitTriageResult;
}

export async function runPersonalAgent(
  question: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }> = []
): Promise<PersonalAgentResponse> {
  const response = await fetch('/api/personal/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, history }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Personal AI agent failed.');
  }
  return (await response.json()) as PersonalAgentResponse;
}

export async function revealPersonalVaultFile(vaultPath: string): Promise<void> {
  const response = await fetch('/api/personal/reveal-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultPath }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not reveal file in Finder.');
  }
}

export async function openPersonalVaultFile(vaultPath: string): Promise<void> {
  const response = await fetch('/api/personal/open-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultPath }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not open file.');
  }
}

export async function movePersonalItemToProject(input: {
  nodeId: string;
  targetProjectId?: string;
  targetFolder?: string;
}): Promise<PersonalStateResponse & { newVaultPath?: string; summary: string }> {
  const response = await fetch('/api/personal/move-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'Could not move item to project.');
  }
  return (await response.json()) as PersonalStateResponse & {
    newVaultPath?: string;
    summary: string;
  };
}

export async function checkRelateHealth(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  try {
    const response = await fetch('/api/health', { method: 'POST' });
    if (!response.ok) return false;
    const health = (await response.json()) as RelateHealthStatus;
    return health.ok === true && health.database?.available === true;
  } catch {
    return false;
  }
}

/**
 * Pure deterministic local-graph query engine used both offline/fallback and in unit tests.
 */
export function evaluateLocalGraphQuery(
  question: string,
  scenarioId: ScenarioId = currentScenarioId
): ContextQueryResult {
  const scenario = getScenarioDefinition(scenarioId);
  const q = question.trim().toLowerCase();
  const timestamp = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (scenario.id === 'presentation_prep') {
    if (
      q.includes('pitch deck') ||
      q.includes('flagged') ||
      q.includes('pitch_v2') ||
      q.includes('slide')
    ) {
      return {
        answer:
          '`pitch_v2.pptx` is flagged because its last modification timestamp is **3 days ago (Dec 1, 14:12)**, whereas `Sarah Feedback Note.md`—linked via `(Sarah Feedback Note.md)-[:NEEDS_REVIEW]->(pitch_v2.pptx)`—was updated **6 hours ago** with revisions for Slide 14 unit economics and p99 latency benchmarks. In addition, `Verify Q4 Latency Benchmarks` (`Task #408`) still blocks `Q4 Executive Pitch`.',
        source: 'local-graph',
        referencedNodeIds: [
          'doc_deck',
          'doc_feedback',
          'per_sarah',
          'tsk_benchmarks',
          'evt_pitch',
        ],
        cypherExecuted:
          'MATCH (n:Document {id: "doc_feedback"})-[:NEEDS_REVIEW]->(d:Document {id: "doc_deck"})-[:PREPARES_FOR]->(e:Event) RETURN n, d, e',
        timestamp,
      };
    }

    if (q.includes('sarah')) {
      return {
        answer:
          '**Sarah Chen** (VP of Product) is connected to 3 active nodes in your local graph:\n1. **Attends** `Q4 Executive Pitch` tomorrow at 09:30 AM as the primary decision maker.\n2. **Mentioned in** `Sarah Feedback Note.md` (updated 6h ago), which flags `pitch_v2.pptx` (`NEEDS_REVIEW`) regarding Slide 14 unit economics.\n3. **Sponsor/Owner of** `Project Horizon Q4`, which has 3 open tasks including `Verify Q4 Latency Benchmarks`.',
        source: 'local-graph',
        referencedNodeIds: [
          'per_sarah',
          'evt_pitch',
          'doc_feedback',
          'doc_deck',
          'prj_horizon',
        ],
        cypherExecuted:
          'MATCH (p:Person {id: "per_sarah"})-[r]-(neighbor) RETURN p, r, neighbor',
        timestamp,
      };
    }

    if (
      q.includes('design review') ||
      q.includes('agenda') ||
      q.includes('18h')
    ) {
      return {
        answer:
          '`Design Review Sync` starts tomorrow at 11:30 AM (in 18h), and its linked preparation file `design_review_agenda.md` (`PREPARES_FOR`) only contains an **18-word draft stub** last touched 4 days ago. Ambient recommends populating the agenda sections before tomorrow morning.',
        source: 'local-graph',
        referencedNodeIds: ['evt_design_rev', 'doc_agenda'],
        cypherExecuted:
          'MATCH (d:Document)-[:PREPARES_FOR]->(e:Event {id: "evt_design_rev"}) RETURN d, e',
        timestamp,
      };
    }

    if (q.includes('task') || q.includes('block') || q.includes('benchmark')) {
      return {
        answer:
          '`Verify Q4 Latency Benchmarks` (`Task #408`, due today at 18:00) directly **BLOCKS** both `Q4 Executive Pitch` and `Project Horizon Q4`. It also **MENTIONS** `Sarah Feedback Note.md` because Slide 14 depends on verified p99 latency numbers.',
        source: 'local-graph',
        referencedNodeIds: [
          'tsk_benchmarks',
          'evt_pitch',
          'prj_horizon',
          'doc_feedback',
        ],
        cypherExecuted:
          'MATCH (t:Task)-[:BLOCKS]->(target) RETURN t, target',
        timestamp,
      };
    }

    // Default comprehensive summary for Presentation Prep
    return {
      answer:
        'Before tomorrow morning, **3 context paths** need your attention:\n1. **Update `pitch_v2.pptx`**: Incorporates `Sarah Feedback Note.md` (modified 6h ago) on Slide 14 unit economics before `Q4 Executive Pitch` at 09:30 AM.\n2. **Complete `Verify Q4 Latency Benchmarks` (`Task #408`)**: Currently `BLOCKS` tomorrow’s pitch and `Project Horizon Q4`.\n3. **Fill `design_review_agenda.md`**: Currently an 18-word stub ahead of `Design Review Sync` at 11:30 AM.',
      source: 'local-graph',
      referencedNodeIds: [
        'evt_pitch',
        'doc_deck',
        'doc_feedback',
        'tsk_benchmarks',
        'evt_design_rev',
        'doc_agenda',
      ],
      cypherExecuted:
        'MATCH (n)-[r:NEEDS_REVIEW|BLOCKS|PREPARES_FOR]->(m) RETURN n, r, m',
      timestamp,
    };
  }

  // Normal workday scenario
  if (q.includes('142') || q.includes('pr') || q.includes('block') || q.includes('wal')) {
    return {
      answer:
        '`Review PR #142 (WAL Compaction)` (`Task #512`) has been waiting **26 hours** and directly **BLOCKS** both `Finalize Cypher Schema Migration` (`Task #519`) and `Relate Local Engine` (v0.9 milestone). Completing this review unblocks the schema migration.',
      source: 'local-graph',
      referencedNodeIds: ['tsk_pr142', 'tsk_migration', 'prj_relate'],
      cypherExecuted:
        'MATCH (t:Task {id: "tsk_pr142"})-[:BLOCKS]->(blocked) RETURN t, blocked',
      timestamp,
    };
  }

  if (q.includes('alex')) {
    return {
      answer:
        '**Alex Rivera** (Staff Systems Engineer) is connected to:\n1. `Weekly Architecture Sync` (`ATTENDS` today at 15:00 PM).\n2. `alex_sync_notes.md` (`MENTIONS` Alex from yesterday’s pairing session on WAL memory overhead).\n3. `Review PR #142 (WAL Compaction)` (assigned by Alex, waiting 26h).',
      source: 'local-graph',
      referencedNodeIds: ['per_alex', 'evt_arch_sync', 'doc_1on1', 'tsk_pr142'],
      cypherExecuted:
        'MATCH (p:Person {id: "per_alex"})-[r]-(neighbor) RETURN p, r, neighbor',
      timestamp,
    };
  }

  if (
    q.includes('rfc') ||
    q.includes('architecture') ||
    q.includes('sync') ||
    q.includes('note')
  ) {
    return {
      answer:
        'For today’s `Weekly Architecture Sync` (15:00 PM), `rfc_09_local_graph.md` is linked via `PREPARES_FOR`, and `alex_sync_notes.md` has a `NEEDS_REVIEW` edge pointing to `rfc_09_local_graph.md` with 2 action items on WAL memory overhead and the zero-copy parser.',
      source: 'local-graph',
      referencedNodeIds: ['evt_arch_sync', 'doc_rfc', 'doc_1on1', 'per_alex'],
      cypherExecuted:
        'MATCH (n:Document)-[:NEEDS_REVIEW]->(rfc:Document)-[:PREPARES_FOR]->(e:Event) RETURN n, rfc, e',
      timestamp,
    };
  }

  return {
    answer:
      'For your **Normal Workday**, the local graph highlights 2 priority items:\n1. **Unblock `Relate Local Engine`**: `Review PR #142 (WAL Compaction)` has waited 26h and `BLOCKS` `Finalize Cypher Schema Migration`.\n2. **Prepare for `Weekly Architecture Sync` (15:00 PM)**: Fold the 2 WAL memory overhead action items from `alex_sync_notes.md` into `rfc_09_local_graph.md`.',
    source: 'local-graph',
    referencedNodeIds: [
      'tsk_pr142',
      'tsk_migration',
      'prj_relate',
      'doc_rfc',
      'doc_1on1',
      'evt_arch_sync',
    ],
    cypherExecuted:
      'MATCH (n)-[r:BLOCKS|NEEDS_REVIEW|PREPARES_FOR]->(m) RETURN n, r, m',
    timestamp,
  };
}

/**
 * Decoupled async interface: queries the Ambient context assistant.
 * Attempts the server-side Gemini endpoint (/api/ambient/query) when running
 * in the browser and falls back cleanly to deterministic graph-grounded answers
 * when offline or when no API key is configured.
 */
export async function queryContext(
  question: string,
  scenarioId: ScenarioId = currentScenarioId
): Promise<ContextQueryResult> {
  const localFallback = evaluateLocalGraphQuery(question, scenarioId);

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const response = await fetch('/api/ambient/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, scenarioId }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          answer?: string;
          referencedNodeIds?: string[];
          cypherExecuted?: string;
          source?: ContextQueryResult['source'];
          timestamp?: string;
        };
        if (data.answer && data.answer.trim().length > 0) {
          return {
            answer: data.answer.trim(),
            source: data.source === 'gemini' ? 'gemini' : 'local-graph',
            referencedNodeIds: Array.isArray(data.referencedNodeIds)
              ? data.referencedNodeIds
              : localFallback.referencedNodeIds,
            cypherExecuted: data.cypherExecuted || localFallback.cypherExecuted,
            timestamp: data.timestamp || localFallback.timestamp,
          };
        }
      }
    } catch {
      // Static previews and offline use keep the deterministic mock answer.
    }
  }

  return localFallback;
}
