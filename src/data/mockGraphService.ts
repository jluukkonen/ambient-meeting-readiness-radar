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
  | 'NEEDS_REVIEW';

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
  };
}

export interface PathTraceStep {
  nodeId: string;
  nodeLabel: NodeLabel;
  nodeTitle: string;
  viaRelationship?: RelationshipType;
}

export interface ProactiveNudge {
  id: string;
  scenarioId: ScenarioId;
  priority: PriorityLevel;
  title: string;
  suggestion: string;
  detectedAt: string;
  primaryNodeId: string;
  relatedNodeIds: string[];
  relatedEdgeIds: string[];
  pathTraceSummary: string;
  pathTraceSteps: PathTraceStep[];
  cypherPattern: string;
  suggestedQuestion: string;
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
          startsIn: '15h 50m',
          location: 'Conference Room B / Hybrid',
          calendar: 'Work Primary',
          attendeeCount: 6,
          readinessState: 'At Risk (2 blockers)',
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
          lastModified: '3 days ago (Dec 1, 14:12)',
          slideCount: 24,
          status: 'Outdated vs Feedback',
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
          lastModified: '6 hours ago (Today, 11:20 AM)',
          wordCount: 340,
          keyExcerpt: 'Revise Slide 14 unit economics & latency benchmarks',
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
          startsIn: '18h 00m',
          location: 'Studio 3',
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
          lastModified: '4 days ago',
          wordCount: 18,
          status: 'Draft Stub (Empty Sections)',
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
          priority: 'High',
          status: 'In Progress (Unverified)',
          linkedSlide: 'Slide 14',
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
          openTasks: 3,
          targetMilestone: 'Executive Sign-off Dec 5',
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
          note: 'Required reviewer & executive sponsor',
        },
      },
      {
        id: 'rel_3',
        source: 'doc_feedback',
        target: 'per_sarah',
        type: 'MENTIONS',
        properties: {
          since: 'Today 11:20',
          note: 'Captured from 1:1 sync with Sarah Chen',
        },
      },
      {
        id: 'rel_4',
        source: 'doc_feedback',
        target: 'doc_deck',
        type: 'NEEDS_REVIEW',
        properties: {
          since: 'Today 11:20',
          note: 'Note modified 66h after pitch_v2.pptx last save',
        },
      },
      {
        id: 'rel_5',
        source: 'tsk_benchmarks',
        target: 'evt_pitch',
        type: 'BLOCKS',
        properties: {
          since: 'Dec 2',
          note: 'Slide 14 numbers depend on benchmark validation',
        },
      },
      {
        id: 'rel_6',
        source: 'tsk_benchmarks',
        target: 'doc_feedback',
        type: 'MENTIONS',
        properties: {
          since: 'Today 11:25',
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
          note: '1 of 3 open tasks before tomorrow demo',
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
          'MATCH (e:Event)<-[:ATTENDS]-(p:Person)<-[:MENTIONS]-(n:Document)-[:NEEDS_REVIEW]->(d:Document)-[:PREPARES_FOR]->(e) WHERE n.updatedAt > d.updatedAt RETURN d, n, p, e',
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
          openTasks: 2,
          health: 'Nominal',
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
          priority: 'High',
          waitingDuration: '26 hours',
          linesChanged: '+412 / -89',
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
          lastModified: '2 days ago',
          openComments: 3,
          status: 'Needs Benchmark Section',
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
          startsIn: '4h 20m',
          location: 'Room 4A',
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
          lastModified: 'Yesterday, 17:05',
          actionItems: 2,
          topic: 'WAL memory overhead & zero-copy parser',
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
          priority: 'Medium',
          status: 'Blocked by PR #142',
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
          since: 'Yesterday 14:00',
          note: 'WAL compaction patch awaits sign-off',
        },
      },
      {
        id: 'nw_rel_2',
        source: 'tsk_pr142',
        target: 'tsk_migration',
        type: 'BLOCKS',
        properties: {
          since: 'Yesterday 15:30',
          note: 'Schema migration depends on new WAL format',
        },
      },
      {
        id: 'nw_rel_3',
        source: 'doc_1on1',
        target: 'per_alex',
        type: 'MENTIONS',
        properties: {
          since: 'Yesterday 17:05',
          note: 'Notes from engineering pairing with Alex',
        },
      },
      {
        id: 'nw_rel_4',
        source: 'per_alex',
        target: 'evt_arch_sync',
        type: 'ATTENDS',
        properties: {
          since: 'Recurring',
          note: 'Co-presenter for storage engine update',
        },
      },
      {
        id: 'nw_rel_5',
        source: 'doc_rfc',
        target: 'evt_arch_sync',
        type: 'PREPARES_FOR',
        properties: {
          since: '3 days ago',
          note: 'RFC scheduled for 15:00 PM architecture walkthrough',
        },
      },
      {
        id: 'nw_rel_6',
        source: 'doc_1on1',
        target: 'doc_rfc',
        type: 'NEEDS_REVIEW',
        properties: {
          since: 'Yesterday 17:05',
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
export async function getNudges(
  scenarioId: ScenarioId = currentScenarioId
): Promise<ProactiveNudge[]> {
  const scenario = getScenarioDefinition(scenarioId);
  return scenario.nudges.map((nudge) => ({
    ...nudge,
    relatedNodeIds: [...nudge.relatedNodeIds],
    relatedEdgeIds: [...nudge.relatedEdgeIds],
    pathTraceSteps: nudge.pathTraceSteps.map((step) => ({ ...step })),
  }));
}

/**
 * Decoupled async interface: returns the 1-hop connected neighborhood of a node
 * along with the scenario's full property graph for context rendering.
 */
export async function getGraphNeighborhood(
  nodeId: string,
  scenarioId: ScenarioId = currentScenarioId
): Promise<GraphNeighborhood> {
  const scenario = getScenarioDefinition(scenarioId);
  const centerNode =
    scenario.nodes.find((n) => n.id === nodeId) ?? scenario.nodes[0];

  const incidentRelationships = scenario.relationships.filter(
    (rel) => rel.source === centerNode.id || rel.target === centerNode.id
  );

  const neighborIds = new Set<string>();
  for (const rel of incidentRelationships) {
    if (rel.source !== centerNode.id) neighborIds.add(rel.source);
    if (rel.target !== centerNode.id) neighborIds.add(rel.target);
  }

  const connectedNodes = scenario.nodes.filter((n) => neighborIds.has(n.id));

  return {
    centerNode,
    connectedNodes,
    relationships: incidentRelationships,
    allNodes: scenario.nodes,
    allRelationships: scenario.relationships,
  };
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
  const scenario = getScenarioDefinition(scenarioId);

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const response = await fetch('/api/ambient/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          scenarioId,
          graphContext: {
            scenarioName: scenario.name,
            nodes: scenario.nodes,
            relationships: scenario.relationships,
            nudges: scenario.nudges,
          },
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          answer?: string;
          referencedNodeIds?: string[];
          cypherExecuted?: string;
        };
        if (data.answer && data.answer.trim().length > 0) {
          const validIds = new Set(scenario.nodes.map((n) => n.id));
          const refs = (
            data.referencedNodeIds && data.referencedNodeIds.length > 0
              ? data.referencedNodeIds.filter((id) => validIds.has(id))
              : localFallback.referencedNodeIds
          );
          return {
            answer: data.answer.trim(),
            source: 'gemini',
            referencedNodeIds:
              refs.length > 0 ? refs : localFallback.referencedNodeIds,
            cypherExecuted:
              data.cypherExecuted || localFallback.cypherExecuted,
            timestamp: localFallback.timestamp,
          };
        }
      }
    } catch {
      // Fall back gracefully to deterministic local-graph reasoning
    }
  }

  return localFallback;
}
