import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { getScenarios } from '../src/data/mockGraphService';
import type {
  AmbientMutationResult,
  AmbientResolveInput,
  AmbientSignalInput,
  AmbientSignalType,
  AmbientScanResult,
  ContextQueryResult,
  EvidenceItem,
  ExtractionType,
  GraphNode,
  GraphRelationship,
  NodeLabel,
  PathTraceStep,
  PriorityLevel,
  ProactiveNudge,
  RelationshipType,
  ResolutionActionType,
  ScenarioId,
} from '../src/data/mockGraphService';

type QueryRow = Record<string, unknown>;

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databasePath = resolve(projectRoot, 'data', 'ambient.rl');
const relatePath = process.env.PATH ?? '';
const relateEnv = {
  ...process.env,
  PATH: [join(homedir(), '.local', 'bin'), relatePath].filter(Boolean).join(delimiter),
};
const relateBinary = process.env.RELATE_BIN || 'relate';
const scenarioIds: readonly ScenarioId[] = ['presentation_prep', 'normal_workday'];

export interface RelateHealth {
  ok: boolean;
  relate: {
    available: boolean;
    version?: string;
    error?: string;
  };
  database: {
    available: boolean;
    path: string;
    nodeCount?: number;
    relationshipCount?: number;
    error?: string;
  };
}

export function isScenarioId(value: string): value is ScenarioId {
  return scenarioIds.includes(value as ScenarioId);
}

let writeQueue: Promise<void> = Promise.resolve();

function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation, operation);
  writeQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

function runRelate(args: string[]): Promise<string> {
  return new Promise((resolveOutput, reject) => {
    execFile(
      relateBinary,
      args,
      {
        cwd: projectRoot,
        env: relateEnv,
        encoding: 'utf8',
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const output = stderr.trim() || stdout.trim();
          reject(new Error(output || error.message));
          return;
        }

        resolveOutput(stdout.trim());
      }
    );
  });
}

function isRecord(value: unknown): value is QueryRow {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRows(stdout: string): QueryRow[] {
  if (!stdout) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid JSON';
    throw new Error(`Relate returned invalid JSON: ${message}`);
  }

  if (Array.isArray(parsed)) {
    return parsed.filter(isRecord);
  }
  if (isRecord(parsed) && Array.isArray(parsed.data)) {
    return parsed.data.filter(isRecord);
  }

  throw new Error('Relate JSON response did not contain a row array.');
}

export async function runRelateQuery(
  statement: string,
  parameters: Record<string, unknown> = {},
  options: { readOnly?: boolean } = {}
): Promise<QueryRow[]> {
  const args = ['--database', databasePath];
  if (options.readOnly !== false) args.push('--read-only');
  args.push('--json', '--max-rows', '0');

  for (const [name, value] of Object.entries(parameters)) {
    const jsonValue = JSON.stringify(value);
    if (jsonValue === undefined) {
      throw new Error(`Relate parameter "${name}" is not JSON serializable.`);
    }
    args.push('--param', `${name}=${jsonValue}`);
  }

  args.push(statement);
  const stdout = await runRelate(args);
  return parseRows(stdout);
}

function stringField(row: QueryRow, key: string): string {
  const value = row[key];
  if (typeof value === 'string') return value;
  return value == null ? '' : String(value);
}

function optionalStringField(row: QueryRow, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

function numberField(row: QueryRow, key: string): number {
  const value = row[key];
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function propertiesFromJson(value: unknown): GraphNode['properties'] {
  if (typeof value !== 'string') return {};
  const parsed: unknown = JSON.parse(value);
  return isRecord(parsed) ? (parsed as GraphNode['properties']) : {};
}

export async function getGraphForScenario(
  scenarioId: ScenarioId
): Promise<{ nodes: GraphNode[]; relationships: GraphRelationship[] }> {
  const [nodeRows, relationshipRows] = await Promise.all([
    runRelateQuery(
      `MATCH (n)
       WHERE n.scenarioId = $scenarioId
       RETURN n.id AS id, n.label AS label, n.title AS title,
              n.subtitle AS subtitle, n.x AS x, n.y AS y,
              n.propertiesJson AS propertiesJson
       ORDER BY id`,
      { scenarioId }
    ),
    runRelateQuery(
      `MATCH ()-[r]->()
       WHERE r.scenarioId = $scenarioId
       RETURN r.id AS id, r.source AS source, r.target AS target,
              r.type AS type, r.propertiesJson AS propertiesJson
       ORDER BY id`,
      { scenarioId }
    ),
  ]);

  const nodes: GraphNode[] = nodeRows.map((row) => ({
    id: stringField(row, 'id'),
    label: stringField(row, 'label') as NodeLabel,
    title: stringField(row, 'title'),
    subtitle: stringField(row, 'subtitle'),
    x: numberField(row, 'x'),
    y: numberField(row, 'y'),
    properties: propertiesFromJson(row.propertiesJson),
  }));

  const relationships: GraphRelationship[] = relationshipRows.map((row) => ({
    id: stringField(row, 'id'),
    source: stringField(row, 'source'),
    target: stringField(row, 'target'),
    type: stringField(row, 'type') as GraphRelationship['type'],
    properties: propertiesFromJson(row.propertiesJson),
  }));

  return { nodes, relationships };
}

const staleFeedbackPattern = `MATCH (event:Event)<-[attends:ATTENDS]-(person:Person)<-[authorRel:AUTHORED_BY|MENTIONS]-(feedback:Document)-[review:NEEDS_REVIEW]->(deck:Document)-[prepares:PREPARES_FOR]->(event)
WHERE event.scenarioId = $scenarioId
  AND event.startsAt IS NOT NULL
  AND feedback.modifiedAt IS NOT NULL
  AND deck.modifiedAt IS NOT NULL
  AND feedback.modifiedAt > deck.modifiedAt
  AND coalesce(feedback.resolved, false) = false
  AND coalesce(review.resolved, false) = false
RETURN event.id AS eventId, event.title AS eventTitle,
       event.startsAt AS eventStartsAt, event.sourceFile AS eventSource,
       person.id AS personId, person.title AS personTitle,
       feedback.id AS feedbackId, feedback.title AS feedbackTitle,
       feedback.modifiedAt AS feedbackModifiedAt,
       feedback.lastModified AS feedbackLastModified,
       feedback.sourceFile AS feedbackSource,
       deck.id AS deckId, deck.title AS deckTitle,
       deck.modifiedAt AS deckModifiedAt,
       deck.lastModified AS deckLastModified,
       deck.sourceFile AS deckSource,
       type(authorRel) AS authorRelType,
       authorRel.id AS authorRelId,
       authorRel.provenance AS authorProvenance,
       attends.id AS attendsId, review.id AS reviewId, prepares.id AS preparesId
ORDER BY feedback.modifiedAt DESC, deck.id LIMIT 50`;

const transitiveBlockerPattern = `MATCH (task:Task)-[blockChain:BLOCKS*1..3]->(blocked)
WHERE task.scenarioId = $scenarioId
  AND blocked.scenarioId = $scenarioId
  AND coalesce(task.status, 'Open') <> 'Done'
  AND coalesce(task.resolved, false) = false
OPTIONAL MATCH (blocked)-[prep:PREPARES_FOR]->(downstream)
WHERE downstream.scenarioId = $scenarioId
RETURN task.id AS taskId, task.title AS taskTitle,
       task.priority AS taskPriority, task.status AS taskStatus,
       task.modifiedAt AS taskModifiedAt, task.sourceFile AS taskSource,
       size(blockChain) AS blockHops,
       [rel IN blockChain | rel.id] AS blockEdgeIds,
       blocked.id AS blockedId, blocked.title AS blockedTitle,
       labels(blocked) AS blockedLabels,
       downstream.id AS downstreamId, downstream.title AS downstreamTitle,
       labels(downstream) AS downstreamLabels,
       downstream.startsAt AS downstreamStartsAt,
       prep.id AS prepEdgeId
ORDER BY task.id, blockHops DESC LIMIT 50`;

const missingAgendaPattern = `MATCH (event:Event)
WHERE event.scenarioId = $scenarioId
  AND event.startsAt IS NOT NULL
  AND coalesce(event.resolved, false) = false
OPTIONAL MATCH (agenda:Document)-[prepares:PREPARES_FOR]->(event)
WHERE coalesce(agenda.resolved, false) = false
WITH event, agenda, prepares
WHERE (event.agendaAttached = false AND agenda IS NULL)
   OR (agenda IS NOT NULL AND (event.agendaAttached = false OR agenda.wordCount < 30))
RETURN event.id AS eventId, event.title AS eventTitle,
       event.startsAt AS eventStartsAt, event.sourceFile AS eventSource,
       agenda.id AS agendaId, agenda.title AS agendaTitle,
       agenda.wordCount AS wordCount,
       agenda.modifiedAt AS agendaModifiedAt,
       agenda.sourceFile AS agendaSource,
       prepares.id AS preparesId
ORDER BY event.startsAt, event.id LIMIT 50`;

const reviewBeforeEventPattern = `MATCH (notes:Document)-[review:NEEDS_REVIEW]->(document:Document)-[prepares:PREPARES_FOR]->(event:Event)
WHERE notes.scenarioId = $scenarioId
  AND notes.actionItems > 0
  AND event.startsAt IS NOT NULL
  AND coalesce(notes.resolved, false) = false
  AND coalesce(review.resolved, false) = false
  AND (document.modifiedAt IS NULL OR notes.modifiedAt IS NULL OR notes.modifiedAt > document.modifiedAt)
RETURN notes.id AS notesId, notes.title AS notesTitle,
       notes.actionItems AS actionItems,
       notes.modifiedAt AS notesModifiedAt, notes.sourceFile AS notesSource,
       document.id AS documentId, document.title AS documentTitle,
       document.modifiedAt AS documentModifiedAt, document.sourceFile AS documentSource,
       event.id AS eventId, event.title AS eventTitle,
       event.startsAt AS eventStartsAt, event.sourceFile AS eventSource,
       review.id AS reviewId, prepares.id AS preparesId
ORDER BY event.startsAt, event.id LIMIT 50`;

const attendeeContextPattern = `MATCH (notes:Document)-[link:AUTHORED_BY|MENTIONS]->(person:Person)-[attends:ATTENDS]->(event:Event)
WHERE notes.scenarioId = $scenarioId
  AND notes.actionItems > 0
  AND event.startsAt IS NOT NULL
  AND coalesce(notes.resolved, false) = false
RETURN notes.id AS notesId, notes.title AS notesTitle,
       notes.modifiedAt AS notesModifiedAt, notes.sourceFile AS notesSource,
       person.id AS personId, person.title AS personTitle,
       event.id AS eventId, event.title AS eventTitle,
       event.startsAt AS eventStartsAt, event.sourceFile AS eventSource,
       type(link) AS linkType, link.id AS linkId, link.provenance AS linkProvenance,
       attends.id AS attendsId
ORDER BY event.startsAt, event.id LIMIT 50`;

function priorityField(value: unknown): PriorityLevel {
  return value === 'Medium' || value === 'Low' ? value : 'High';
}

function provenanceField(value: unknown, fallback: ExtractionType = 'explicit'): ExtractionType {
  if (value === 'explicit' || value === 'extracted' || value === 'inferred') {
    return value;
  }
  return fallback;
}

function stringArrayField(row: QueryRow, key: string): string[] {
  const value = row[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function firstNodeLabel(row: QueryRow, key: string, fallback: NodeLabel = 'Project'): NodeLabel {
  const labels = stringArrayField(row, key);
  const valid: NodeLabel[] = ['Event', 'Document', 'Person', 'Task', 'Project'];
  return (labels.find((item): item is NodeLabel => valid.includes(item as NodeLabel)) ?? fallback);
}

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function formatHumanDate(value: string): string {
  if (!ISO_TIMESTAMP_RE.test(value.trim())) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function detectedAt(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function getProactiveNudges(
  scenarioId: ScenarioId
): Promise<ProactiveNudge[]> {
  const parameters = { scenarioId };
  const [staleRows, blockedRows, agendaRows, reviewRows, attendeeRows] =
    await Promise.all([
      runRelateQuery(staleFeedbackPattern, parameters),
      runRelateQuery(transitiveBlockerPattern, parameters),
      runRelateQuery(missingAgendaPattern, parameters),
      runRelateQuery(reviewBeforeEventPattern, parameters),
      runRelateQuery(attendeeContextPattern, parameters),
    ]);

  const nudges: ProactiveNudge[] = [];
  const coveredFeedbackDeckPairs = new Set<string>();
  const coveredNoteEventPairs = new Set<string>();

  // Deduplicate stale feedback rows by (eventId, feedbackId, deckId), preferring AUTHORED_BY over MENTIONS
  const staleByKey = new Map<string, QueryRow>();
  for (const row of staleRows) {
    const key = `${stringField(row, 'eventId')}::${stringField(row, 'feedbackId')}::${stringField(row, 'deckId')}`;
    const existing = staleByKey.get(key);
    if (!existing || stringField(row, 'authorRelType') === 'AUTHORED_BY') {
      staleByKey.set(key, row);
    }
  }

  for (const row of staleByKey.values()) {
    const eventId = stringField(row, 'eventId');
    const eventTitle = stringField(row, 'eventTitle');
    const eventStartsAt = formatHumanDate(stringField(row, 'eventStartsAt'));
    const eventSource = stringField(row, 'eventSource') || 'calendar.ics';
    const personId = stringField(row, 'personId');
    const personTitle = stringField(row, 'personTitle');
    const feedbackId = stringField(row, 'feedbackId');
    const feedbackTitle = stringField(row, 'feedbackTitle');
    const feedbackModifiedAt = formatHumanDate(
      stringField(row, 'feedbackModifiedAt') || stringField(row, 'feedbackLastModified')
    );
    const feedbackSource = stringField(row, 'feedbackSource') || feedbackTitle;
    const deckId = stringField(row, 'deckId');
    const deckTitle = stringField(row, 'deckTitle');
    const deckModifiedAt = formatHumanDate(
      stringField(row, 'deckModifiedAt') || stringField(row, 'deckLastModified')
    );
    const deckSource = stringField(row, 'deckSource') || deckTitle;
    const authorRelType = (stringField(row, 'authorRelType') === 'AUTHORED_BY'
      ? 'AUTHORED_BY'
      : 'MENTIONS') as RelationshipType;
    const authorProvenance = provenanceField(
      row.authorProvenance,
      authorRelType === 'AUTHORED_BY' ? 'extracted' : 'inferred'
    );

    coveredFeedbackDeckPairs.add(`${feedbackId}::${deckId}::${eventId}`);
    coveredNoteEventPairs.add(`${feedbackId}::${eventId}`);

    const personFirstName = personTitle.split(/\s+/)[0]?.toLowerCase() ?? '';
    const isDirectPersonFeedback =
      personFirstName.length > 0 && feedbackTitle.toLowerCase().includes(personFirstName);
    const nudgeTitle = isDirectPersonFeedback
      ? `${deckTitle} hasn't been updated since ${personTitle}'s feedback`
      : `${deckTitle} needs updates from ${feedbackTitle}`;

    const evidence: EvidenceItem[] = [
      {
        label: authorRelType === 'AUTHORED_BY' ? 'Stakeholder feedback received' : 'Related note updated',
        detail: `${feedbackTitle} (${authorRelType === 'AUTHORED_BY' ? `authored by ${personTitle}` : `mentions ${personTitle}`})`,
        sourceFile: feedbackSource,
        timestamp: feedbackModifiedAt,
        provenance: authorProvenance,
        nodeId: feedbackId,
      },
      {
        label: 'Presentation last saved earlier',
        detail: `${deckTitle} was last updated before the feedback arrived`,
        sourceFile: deckSource,
        timestamp: deckModifiedAt,
        provenance: 'explicit',
        nodeId: deckId,
      },
      {
        label: 'Stakeholder attends upcoming meeting',
        detail: `${personTitle} attends ${eventTitle}`,
        sourceFile: eventSource,
        timestamp: eventStartsAt,
        provenance: 'explicit',
        nodeId: eventId,
      },
    ];

    nudges.push({
      id: `relate_stale_feedback_${deckId}_${feedbackId}_${eventId}`,
      scenarioId,
      priority: 'High',
      title: nudgeTitle,
      suggestion: `${feedbackTitle} (${feedbackModifiedAt}) is newer than ${deckTitle} (${deckModifiedAt}), and ${personTitle} attends ${eventTitle}.`,
      detectedAt: detectedAt(),
      primaryNodeId: deckId,
      meetingId: eventId,
      meetingTitle: eventTitle,
      relatedNodeIds: [eventId, personId, feedbackId, deckId],
      relatedEdgeIds: [
        stringField(row, 'attendsId'),
        stringField(row, 'authorRelId'),
        stringField(row, 'reviewId'),
        stringField(row, 'preparesId'),
      ],
      pathTraceSummary: `Event: ${eventTitle} <- ATTENDS <- Person: ${personTitle} <- ${authorRelType} <- ${feedbackTitle} -> NEEDS_REVIEW -> ${deckTitle}`,
      pathTraceSteps: [
        { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle, viaRelationship: 'ATTENDS' },
        { nodeId: personId, nodeLabel: 'Person', nodeTitle: personTitle, viaRelationship: authorRelType },
        { nodeId: feedbackId, nodeLabel: 'Document', nodeTitle: feedbackTitle, viaRelationship: 'NEEDS_REVIEW' },
        { nodeId: deckId, nodeLabel: 'Document', nodeTitle: deckTitle },
      ],
      cypherPattern: staleFeedbackPattern,
      suggestedQuestion: `What changed in ${feedbackTitle} that affects ${deckTitle} before ${eventTitle}?`,
      evidence,
      resolutionAction: {
        type: 'mark_deck_updated',
        label: `Mark ${deckTitle} Updated`,
        targetNodeId: deckId,
      },
    });
  }

  // Group multi-hop transitive blockers per task so each blocking task yields one complete blast-radius card
  const blockersByTask = new Map<string, QueryRow[]>();
  for (const row of blockedRows) {
    const taskId = stringField(row, 'taskId');
    const list = blockersByTask.get(taskId) ?? [];
    list.push(row);
    blockersByTask.set(taskId, list);
  }

  for (const [taskId, rows] of blockersByTask.entries()) {
    const primary = rows[0];
    const taskTitle = stringField(primary, 'taskTitle');
    const taskSource = stringField(primary, 'taskSource') || 'Local Tasks DB';
    const taskModifiedAt = formatHumanDate(stringField(primary, 'taskModifiedAt'));
    const relatedNodes = new Set<string>([taskId]);
    const relatedEdges = new Set<string>();
    const steps: PathTraceStep[] = [];
    const evidence: EvidenceItem[] = [
      {
        label: 'Open blocking task',
        detail: `${taskTitle} (${stringField(primary, 'taskStatus') || 'Open'})`,
        sourceFile: taskSource,
        timestamp: taskModifiedAt || undefined,
        provenance: 'explicit',
        nodeId: taskId,
      },
    ];

    let meetingId: string | undefined;
    let meetingTitle: string | undefined;
    let primaryTargetTitle = '';
    let downstreamTitle = '';
    let maxHops = 1;

    // Prefer a 2-hop chain (task -> mid -> downstream) for the headline path when available
    const chainRow =
      rows.find((row) => optionalStringField(row, 'downstreamId')) ?? rows[0];

    for (const row of rows) {
      const bId = stringField(row, 'blockedId');
      const bTitle = stringField(row, 'blockedTitle');
      const bLabel = firstNodeLabel(row, 'blockedLabels', 'Project');
      const dId = optionalStringField(row, 'downstreamId');
      const dTitle = optionalStringField(row, 'downstreamTitle');
      const dLabel = dId ? firstNodeLabel(row, 'downstreamLabels', 'Event') : undefined;
      const hops = numberField(row, 'blockHops') + (dId ? 1 : 0);
      if (hops > maxHops) maxHops = hops;

      relatedNodes.add(bId);
      for (const edgeId of stringArrayField(row, 'blockEdgeIds')) {
        if (edgeId) relatedEdges.add(edgeId);
      }
      if (dId) {
        relatedNodes.add(dId);
        const prepId = optionalStringField(row, 'prepEdgeId');
        if (prepId) relatedEdges.add(prepId);
      }

      if (bLabel === 'Event' && !meetingId) {
        meetingId = bId;
        meetingTitle = bTitle;
      } else if (dId && dLabel === 'Event' && !meetingId) {
        meetingId = dId;
        meetingTitle = dTitle;
      }
    }

    const midId = stringField(chainRow, 'blockedId');
    const midTitle = stringField(chainRow, 'blockedTitle');
    const midLabel = firstNodeLabel(chainRow, 'blockedLabels', 'Project');
    const dsId = optionalStringField(chainRow, 'downstreamId');
    const dsTitle = optionalStringField(chainRow, 'downstreamTitle');
    const dsLabel = dsId ? firstNodeLabel(chainRow, 'downstreamLabels', 'Event') : undefined;

    primaryTargetTitle = midTitle;
    downstreamTitle = dsTitle ?? '';

    steps.push({
      nodeId: taskId,
      nodeLabel: 'Task',
      nodeTitle: taskTitle,
      viaRelationship: 'BLOCKS',
    });
    if (dsId && dsTitle && dsLabel) {
      steps.push({
        nodeId: midId,
        nodeLabel: midLabel,
        nodeTitle: midTitle,
        viaRelationship: 'PREPARES_FOR',
      });
      steps.push({
        nodeId: dsId,
        nodeLabel: dsLabel,
        nodeTitle: dsTitle,
      });
      evidence.push({
        label: 'Direct dependency blocked',
        detail: `${taskTitle} blocks ${midTitle}`,
        sourceFile: taskSource,
        provenance: 'explicit',
        nodeId: midId,
      });
      evidence.push({
        label: `Downstream impact (${maxHops}-hop traversal)`,
        detail: `${midTitle} prepares for ${dsTitle}`,
        sourceFile: taskSource,
        timestamp: formatHumanDate(stringField(chainRow, 'downstreamStartsAt')) || undefined,
        provenance: 'explicit',
        nodeId: dsId,
      });
    } else {
      steps.push({
        nodeId: midId,
        nodeLabel: midLabel,
        nodeTitle: midTitle,
      });
      evidence.push({
        label: 'Blocked target',
        detail: `${taskTitle} directly blocks ${midTitle}`,
        sourceFile: taskSource,
        provenance: 'explicit',
        nodeId: midId,
      });
    }

    const title = downstreamTitle
      ? `${taskTitle} blocks ${primaryTargetTitle} → ${downstreamTitle}`
      : `${taskTitle} is blocking ${primaryTargetTitle}`;
    const suggestion = downstreamTitle
      ? `${maxHops}-hop impact chain: ${taskTitle} blocks ${primaryTargetTitle}, putting ${downstreamTitle} at risk.`
      : `${taskTitle} is still open and directly blocks ${primaryTargetTitle}.`;

    nudges.push({
      id: `relate_blocked_task_${taskId}`,
      scenarioId,
      priority: priorityField(primary.taskPriority),
      title,
      suggestion,
      detectedAt: detectedAt(),
      primaryNodeId: taskId,
      meetingId,
      meetingTitle,
      relatedNodeIds: [...relatedNodes],
      relatedEdgeIds: [...relatedEdges],
      pathTraceSummary: downstreamTitle
        ? `Task: ${taskTitle} -> BLOCKS -> ${midLabel}: ${midTitle} -> PREPARES_FOR -> ${dsLabel}: ${downstreamTitle}`
        : `Task: ${taskTitle} -> BLOCKS -> ${midLabel}: ${midTitle}`,
      pathTraceSteps: steps,
      cypherPattern: transitiveBlockerPattern,
      suggestedQuestion: `What downstream milestones or meetings does ${taskTitle} block?`,
      evidence,
      resolutionAction: {
        type: 'mark_task_done',
        label: 'Mark Task Done',
        targetNodeId: taskId,
      },
    });
  }

  for (const row of agendaRows) {
    const eventId = stringField(row, 'eventId');
    const eventTitle = stringField(row, 'eventTitle');
    const eventStartsAt = formatHumanDate(stringField(row, 'eventStartsAt'));
    const eventSource = stringField(row, 'eventSource') || 'calendar.ics';
    const agendaId = optionalStringField(row, 'agendaId');
    const agendaTitle = optionalStringField(row, 'agendaTitle');
    const agendaSource = optionalStringField(row, 'agendaSource') || agendaTitle || eventSource;
    const agendaModifiedAt = formatHumanDate(stringField(row, 'agendaModifiedAt'));
    const wordCount = numberField(row, 'wordCount');
    const preparesId = optionalStringField(row, 'preparesId');

    if (agendaId && agendaTitle) {
      nudges.push({
        id: `relate_missing_agenda_${eventId}_${agendaId}`,
        scenarioId,
        priority: 'Medium',
        title: `${eventTitle} is missing a complete agenda`,
        suggestion: `${agendaTitle} contains only ${wordCount} words ahead of ${eventTitle} (${eventStartsAt}).`,
        detectedAt: detectedAt(),
        primaryNodeId: agendaId,
        meetingId: eventId,
        meetingTitle: eventTitle,
        relatedNodeIds: [eventId, agendaId],
        relatedEdgeIds: preparesId ? [preparesId] : [],
        pathTraceSummary: `Event: ${eventTitle} <- PREPARES_FOR <- Document: ${agendaTitle}`,
        pathTraceSteps: [
          { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle, viaRelationship: 'PREPARES_FOR' },
          { nodeId: agendaId, nodeLabel: 'Document', nodeTitle: agendaTitle },
        ],
        cypherPattern: missingAgendaPattern,
        suggestedQuestion: `What is missing for ${eventTitle}?`,
        evidence: [
          {
            label: 'Agenda stub detected',
            detail: `${agendaTitle} has only ${wordCount} words`,
            sourceFile: agendaSource,
            timestamp: agendaModifiedAt || undefined,
            provenance: 'explicit',
            nodeId: agendaId,
          },
          {
            label: 'Upcoming meeting',
            detail: `${eventTitle} has no finalized agenda attached`,
            sourceFile: eventSource,
            timestamp: eventStartsAt,
            provenance: 'explicit',
            nodeId: eventId,
          },
        ],
        resolutionAction: {
          type: 'acknowledge',
          label: 'Mark Agenda Ready',
          targetNodeId: agendaId,
        },
      });
    } else {
      nudges.push({
        id: `relate_missing_agenda_${eventId}`,
        scenarioId,
        priority: 'Medium',
        title: `${eventTitle} has no linked agenda document`,
        suggestion: `${eventTitle} (${eventStartsAt}) has agendaAttached = false and no linked preparation document in Relate.`,
        detectedAt: detectedAt(),
        primaryNodeId: eventId,
        meetingId: eventId,
        meetingTitle: eventTitle,
        relatedNodeIds: [eventId],
        relatedEdgeIds: [],
        pathTraceSummary: `Event: ${eventTitle} (no PREPARES_FOR agenda document linked)`,
        pathTraceSteps: [
          { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle },
        ],
        cypherPattern: missingAgendaPattern,
        suggestedQuestion: `What preparation is missing for ${eventTitle}?`,
        evidence: [
          {
            label: 'No agenda attached',
            detail: `${eventTitle} has no linked preparation document`,
            sourceFile: eventSource,
            timestamp: eventStartsAt,
            provenance: 'explicit',
            nodeId: eventId,
          },
        ],
        resolutionAction: {
          type: 'acknowledge',
          label: 'Mark Agenda Ready',
          targetNodeId: eventId,
        },
      });
    }
  }

  for (const row of reviewRows) {
    const notesId = stringField(row, 'notesId');
    const notesTitle = stringField(row, 'notesTitle');
    const notesSource = stringField(row, 'notesSource') || notesTitle;
    const notesModifiedAt = formatHumanDate(stringField(row, 'notesModifiedAt'));
    const documentId = stringField(row, 'documentId');
    const documentTitle = stringField(row, 'documentTitle');
    const documentSource = stringField(row, 'documentSource') || documentTitle;
    const documentModifiedAt = formatHumanDate(stringField(row, 'documentModifiedAt'));
    const eventId = stringField(row, 'eventId');
    const eventTitle = stringField(row, 'eventTitle');
    const eventStartsAt = formatHumanDate(stringField(row, 'eventStartsAt'));

    if (coveredFeedbackDeckPairs.has(`${notesId}::${documentId}::${eventId}`)) {
      continue;
    }
    coveredNoteEventPairs.add(`${notesId}::${eventId}`);

    const actionItems = numberField(row, 'actionItems');
    nudges.push({
      id: `relate_review_before_event_${documentId}_${notesId}_${eventId}`,
      scenarioId,
      priority: 'Medium',
      title: `${documentTitle} needs review from ${notesTitle}`,
      suggestion: `${notesTitle} contains ${actionItems} open action items for ${documentTitle} ahead of ${eventTitle}.`,
      detectedAt: detectedAt(),
      primaryNodeId: documentId,
      meetingId: eventId,
      meetingTitle: eventTitle,
      relatedNodeIds: [notesId, documentId, eventId],
      relatedEdgeIds: [stringField(row, 'reviewId'), stringField(row, 'preparesId')],
      pathTraceSummary: `Document: ${notesTitle} -> NEEDS_REVIEW -> ${documentTitle} -> PREPARES_FOR -> Event: ${eventTitle}`,
      pathTraceSteps: [
        { nodeId: notesId, nodeLabel: 'Document', nodeTitle: notesTitle, viaRelationship: 'NEEDS_REVIEW' },
        { nodeId: documentId, nodeLabel: 'Document', nodeTitle: documentTitle, viaRelationship: 'PREPARES_FOR' },
        { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle },
      ],
      cypherPattern: reviewBeforeEventPattern,
      suggestedQuestion: `What still needs review before ${eventTitle}?`,
      evidence: [
        {
          label: 'Action note linked',
          detail: `${notesTitle} lists ${actionItems} action items`,
          sourceFile: notesSource,
          timestamp: notesModifiedAt || undefined,
          provenance: 'extracted',
          nodeId: notesId,
        },
        {
          label: 'Preparation document',
          detail: `${documentTitle} prepares for ${eventTitle} (${eventStartsAt})`,
          sourceFile: documentSource,
          timestamp: documentModifiedAt || undefined,
          provenance: 'explicit',
          nodeId: documentId,
        },
      ],
      resolutionAction: {
        type: 'mark_deck_updated',
        label: `Mark ${documentTitle} Updated`,
        targetNodeId: documentId,
      },
    });
  }

  for (const row of attendeeRows) {
    const notesId = stringField(row, 'notesId');
    const notesTitle = stringField(row, 'notesTitle');
    const notesSource = stringField(row, 'notesSource') || notesTitle;
    const notesModifiedAt = formatHumanDate(stringField(row, 'notesModifiedAt'));
    const personId = stringField(row, 'personId');
    const personTitle = stringField(row, 'personTitle');
    const eventId = stringField(row, 'eventId');
    const eventTitle = stringField(row, 'eventTitle');
    const eventStartsAt = formatHumanDate(stringField(row, 'eventStartsAt'));
    const linkType = (stringField(row, 'linkType') === 'AUTHORED_BY'
      ? 'AUTHORED_BY'
      : 'MENTIONS') as RelationshipType;
    const linkProvenance = provenanceField(
      row.linkProvenance,
      linkType === 'AUTHORED_BY' ? 'extracted' : 'inferred'
    );

    if (coveredNoteEventPairs.has(`${notesId}::${eventId}`)) {
      continue;
    }
    coveredNoteEventPairs.add(`${notesId}::${eventId}`);

    nudges.push({
      id: `relate_attendee_context_${personId}_${eventId}_${notesId}`,
      scenarioId,
      priority: 'Low',
      title: `${personTitle} attends ${eventTitle} — ${notesTitle}`,
      suggestion: `Review ${notesTitle} (${linkType === 'AUTHORED_BY' ? 'authored by' : 'mentions'} ${personTitle}) before ${eventTitle}.`,
      detectedAt: detectedAt(),
      primaryNodeId: personId,
      meetingId: eventId,
      meetingTitle: eventTitle,
      relatedNodeIds: [notesId, personId, eventId],
      relatedEdgeIds: [stringField(row, 'linkId'), stringField(row, 'attendsId')],
      pathTraceSummary: `Document: ${notesTitle} -> ${linkType} -> Person: ${personTitle} -> ATTENDS -> Event: ${eventTitle}`,
      pathTraceSteps: [
        { nodeId: notesId, nodeLabel: 'Document', nodeTitle: notesTitle, viaRelationship: linkType },
        { nodeId: personId, nodeLabel: 'Person', nodeTitle: personTitle, viaRelationship: 'ATTENDS' },
        { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle },
      ],
      cypherPattern: attendeeContextPattern,
      suggestedQuestion: `Summarize the notes connected to ${personTitle}.`,
      evidence: [
        {
          label: linkType === 'AUTHORED_BY' ? 'Note authored by attendee' : 'Note mentions attendee',
          detail: `${notesTitle} → ${personTitle}`,
          sourceFile: notesSource,
          timestamp: notesModifiedAt || undefined,
          provenance: linkProvenance,
          nodeId: notesId,
        },
        {
          label: 'Attendee on upcoming invite',
          detail: `${personTitle} attends ${eventTitle}`,
          sourceFile: stringField(row, 'eventSource') || 'calendar.ics',
          timestamp: eventStartsAt,
          provenance: 'explicit',
          nodeId: eventId,
        },
      ],
      resolutionAction: {
        type: 'acknowledge',
        label: 'Mark Reviewed',
        targetNodeId: notesId,
      },
    });
  }

  return nudges;
}

const seedNodeLabels: readonly NodeLabel[] = [
  'Event',
  'Document',
  'Person',
  'Task',
  'Project',
];
const seedRelationshipTypes: readonly GraphRelationship['type'][] = [
  'PREPARES_FOR',
  'ATTENDS',
  'BLOCKS',
  'MENTIONS',
  'NEEDS_REVIEW',
  'AUTHORED_BY',
];
const resolutionActionTypes: readonly ResolutionActionType[] = [
  'mark_deck_updated',
  'mark_task_done',
  'acknowledge',
];
const ambientSignalTypes: readonly AmbientSignalType[] = [
  'email_feedback',
  'file_modified',
  'task_blocker',
  'calendar_invite',
  'note_feedback',
];

export class RelateInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RelateInputError';
  }
}

export function isAmbientSignalType(value: unknown): value is AmbientSignalType {
  return typeof value === 'string' && ambientSignalTypes.includes(value as AmbientSignalType);
}

export function isRelationshipType(value: unknown): value is GraphRelationship['type'] {
  return typeof value === 'string' && seedRelationshipTypes.includes(value as GraphRelationship['type']);
}

export function isResolutionActionType(value: unknown): value is ResolutionActionType {
  return typeof value === 'string' && resolutionActionTypes.includes(value as ResolutionActionType);
}

function buildNodeRow(node: GraphNode, scenarioId: ScenarioId): Record<string, unknown> {
  return {
    ...node.properties,
    id: node.id,
    label: node.label,
    scenarioId,
    title: node.title,
    subtitle: node.subtitle,
    x: node.x,
    y: node.y,
    propertiesJson: JSON.stringify(node.properties),
  };
}

function buildRelationshipRow(
  relationship: GraphRelationship,
  scenarioId: ScenarioId
): Record<string, unknown> {
  return {
    ...relationship.properties,
    id: relationship.id,
    source: relationship.source,
    target: relationship.target,
    type: relationship.type,
    scenarioId,
    propertiesJson: JSON.stringify(relationship.properties),
  };
}

const relateSearchIndexes = [
  {
    label: 'Event',
    name: 'ambient_event_search',
    statement: 'CREATE FULLTEXT INDEX ambient_event_search IF NOT EXISTS FOR (n:Event) ON EACH [n.title, n.subtitle, n.content]',
  },
  {
    label: 'Document',
    name: 'ambient_document_search',
    statement: 'CREATE FULLTEXT INDEX ambient_document_search IF NOT EXISTS FOR (n:Document) ON EACH [n.title, n.subtitle, n.content, n.keyExcerpt]',
  },
  {
    label: 'Person',
    name: 'ambient_person_search',
    statement: 'CREATE FULLTEXT INDEX ambient_person_search IF NOT EXISTS FOR (n:Person) ON EACH [n.title, n.subtitle]',
  },
  {
    label: 'Task',
    name: 'ambient_task_search',
    statement: 'CREATE FULLTEXT INDEX ambient_task_search IF NOT EXISTS FOR (n:Task) ON EACH [n.title, n.subtitle, n.content]',
  },
  {
    label: 'Project',
    name: 'ambient_project_search',
    statement: 'CREATE FULLTEXT INDEX ambient_project_search IF NOT EXISTS FOR (n:Project) ON EACH [n.title, n.subtitle, n.content]',
  },
] as const;

async function ensureRelateSearchIndexes(recreate = false): Promise<void> {
  for (const index of relateSearchIndexes) {
    if (recreate) {
      await runRelateQuery('DROP INDEX ' + index.name + ' IF EXISTS', {}, { readOnly: false });
    }
    await runRelateQuery(index.statement, {}, { readOnly: false });
  }
}

async function rebuildDemoStore(): Promise<{ nodeCount: number; relationshipCount: number }> {
  mkdirSync(dirname(databasePath), { recursive: true });
  const scenarios = getScenarios();
  await runRelateQuery('MATCH (n) DETACH DELETE n', {}, { readOnly: false });
  await ensureRelateSearchIndexes(true);

  let nodeCount = 0;
  let relationshipCount = 0;

  for (const label of seedNodeLabels) {
    const rows = scenarios.flatMap((scenario) =>
      scenario.nodes
        .filter((node) => node.label === label)
        .map((node) => buildNodeRow(node, scenario.id))
    );
    if (!rows.length) continue;
    const created = await runRelateQuery(
      'UNWIND $rows AS row CREATE (n:' + label + ') SET n += row RETURN count(n) AS created',
      { rows },
      { readOnly: false }
    );
    nodeCount += Number(created[0]?.created ?? 0);
  }

  for (const type of seedRelationshipTypes) {
    const rows = scenarios.flatMap((scenario) =>
      scenario.relationships
        .filter((relationship) => relationship.type === type)
        .map((relationship) => buildRelationshipRow(relationship, scenario.id))
    );
    if (!rows.length) continue;
    const statement =
      'UNWIND $rows AS row ' +
      'MATCH (source {id: row.source, scenarioId: row.scenarioId}) ' +
      'MATCH (target {id: row.target, scenarioId: row.scenarioId}) ' +
      'CREATE (source)-[r:' + type + ']->(target) SET r += row ' +
      'RETURN count(r) AS created';
    const created = await runRelateQuery(statement, { rows }, { readOnly: false });
    relationshipCount += Number(created[0]?.created ?? 0);
  }

  return { nodeCount, relationshipCount };
}

export function resetRelateStore(): Promise<{ nodeCount: number; relationshipCount: number }> {
  return serializeWrite(rebuildDemoStore);
}

export async function resetRelateDemoGraph(
  scenarioId: ScenarioId
): Promise<AmbientMutationResult> {
  return serializeWrite(async () => {
    const counts = await rebuildDemoStore();
    const [graph, nudges] = await Promise.all([
      getGraphForScenario(scenarioId),
      getProactiveNudges(scenarioId),
    ]);
    return { graph, nudges, ...counts };
  });
}

function defaultRelationshipForSignal(signalType: AmbientSignalType): GraphRelationship['type'] {
  if (signalType === 'task_blocker') return 'BLOCKS';
  if (signalType === 'calendar_invite') return 'ATTENDS';
  if (signalType === 'file_modified') return 'NEEDS_REVIEW';
  if (signalType === 'email_feedback' || signalType === 'note_feedback') return 'NEEDS_REVIEW';
  return 'MENTIONS';
}

function targetLabelForRelationship(type: GraphRelationship['type']): NodeLabel {
  if (type === 'ATTENDS' || type === 'MENTIONS') return 'Person';
  if (type === 'BLOCKS') return 'Project';
  if (type === 'PREPARES_FOR') return 'Event';
  return 'Document';
}

function labelForSignal(signalType: AmbientSignalType): NodeLabel {
  if (signalType === 'task_blocker') return 'Task';
  if (signalType === 'calendar_invite') return 'Event';
  return 'Document';
}

function coordinatesForSignal(
  nodes: GraphNode[],
  anchor: GraphNode
): { x: number; y: number } {
  const radii = [82, 108, 134, 160, 186];
  let best = { x: anchor.x, y: anchor.y };
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const radius of radii) {
    for (let step = 0; step < 16; step += 1) {
      const angle = (Math.PI * 2 * step) / 16;
      const x = Math.max(72, Math.min(688, Math.round(anchor.x + Math.cos(angle) * radius)));
      const y = Math.max(48, Math.min(400, Math.round(anchor.y + Math.sin(angle) * radius)));
      const nearestDistance = nodes.reduce((nearest, node) => {
        const distance = Math.hypot(node.x - x, node.y - y);
        return Math.min(nearest, distance);
      }, Number.POSITIVE_INFINITY);
      const score = nearestDistance - Math.hypot(x - anchor.x, y - anchor.y) * 0.12;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

function signalNodeProperties(
  signalType: AmbientSignalType,
  content: string,
  createdAt: string
): GraphNode['properties'] {
  const properties: GraphNode['properties'] = {
    signalType,
    content,
    createdAt,
    modifiedAt: createdAt,
    lastModified: formatHumanDate(createdAt),
    sourceFile: 'Ambient Signal Simulator',
    provenance: 'explicit',
    source: 'Ambient Signal Simulator',
  };
  if (signalType === 'task_blocker') {
    properties.priority = 'High';
    properties.status = 'Open';
  }
  if (
    signalType === 'email_feedback' ||
    signalType === 'file_modified' ||
    signalType === 'note_feedback'
  ) {
    properties.actionItems = 1;
    properties.status = 'Needs Review';
  }
  if (signalType === 'calendar_invite') {
    properties.startsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    properties.startsIn = '1h';
    properties.agendaAttached = false;
  }
  return properties;
}

export async function resolveAmbientRisk(
  input: AmbientResolveInput
): Promise<AmbientMutationResult> {
  if (!isScenarioId(input.scenarioId)) {
    throw new RelateInputError('A valid scenarioId is required.');
  }
  if (!isResolutionActionType(input.actionType)) {
    throw new RelateInputError('Unsupported resolution actionType.');
  }
  const targetNodeId = input.targetNodeId?.trim();
  if (!targetNodeId) {
    throw new RelateInputError('targetNodeId is required.');
  }

  return serializeWrite(async () => {
    const graph = await getGraphForScenario(input.scenarioId);
    const targetNode = graph.nodes.find((node) => node.id === targetNodeId);
    if (!targetNode) {
      throw new RelateInputError('targetNodeId was not found in this scenario.');
    }

    const nowIso = new Date().toISOString();
    const humanNow = formatHumanDate(nowIso);
    const updatedProps: GraphNode['properties'] = { ...targetNode.properties };

    if (input.actionType === 'mark_deck_updated') {
      updatedProps.modifiedAt = nowIso;
      updatedProps.lastModified = humanNow;
      updatedProps.status = 'Synced with Feedback';
      if (input.note?.trim()) updatedProps.resolutionNote = input.note.trim();
    } else if (input.actionType === 'mark_task_done') {
      updatedProps.status = 'Done';
      updatedProps.resolved = true;
      updatedProps.resolvedAt = nowIso;
      updatedProps.modifiedAt = nowIso;
      if (input.note?.trim()) updatedProps.resolutionNote = input.note.trim();
    } else {
      updatedProps.resolved = true;
      updatedProps.resolvedAt = nowIso;
      updatedProps.status = 'Reviewed';
      if (input.note?.trim()) updatedProps.resolutionNote = input.note.trim();
    }

    const updatedNode: GraphNode = {
      ...targetNode,
      properties: updatedProps,
    };

    const nodePatch: Record<string, unknown> = {
      ...updatedProps,
      propertiesJson: JSON.stringify(updatedProps),
    };

    await runRelateQuery(
      'MATCH (n {id: $targetNodeId, scenarioId: $scenarioId}) SET n += $patch RETURN n.id AS nodeId',
      {
        scenarioId: input.scenarioId,
        targetNodeId,
        patch: nodePatch,
      },
      { readOnly: false }
    );

    const [updatedGraph, nudges] = await Promise.all([
      getGraphForScenario(input.scenarioId),
      getProactiveNudges(input.scenarioId),
    ]);
    return {
      graph: updatedGraph,
      nudges,
      updatedNode,
    };
  });
}

export async function ingestAmbientSignal(
  input: AmbientSignalInput
): Promise<AmbientMutationResult> {
  if (!isAmbientSignalType(input.signalType)) {
    throw new RelateInputError('Unsupported signalType.');
  }
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || !content) {
    throw new RelateInputError('Title and content are required.');
  }
  if (title.length > 140 || content.length > 2000) {
    throw new RelateInputError('Title must be at most 140 characters and content at most 2000.');
  }

  const relationshipType = input.relationshipType ?? defaultRelationshipForSignal(input.signalType);
  if (!isRelationshipType(relationshipType)) {
    throw new RelateInputError('Unsupported relationshipType.');
  }

  return serializeWrite(async () => {
    const graph = await getGraphForScenario(input.scenarioId);
    const targetLabel = targetLabelForRelationship(relationshipType);
    const targetNode =
      (input.targetNodeId
        ? graph.nodes.find((node) => node.id === input.targetNodeId)
        : undefined) ??
      graph.nodes.find((node) => node.label === targetLabel);
    if (!targetNode || (input.targetNodeId && targetNode.id !== input.targetNodeId)) {
      throw new RelateInputError('targetNodeId is not in this scenario.');
    }

    // Semantically accurate file_modified: update the target Document's modifiedAt in place
    if (input.signalType === 'file_modified' && targetNode.label === 'Document') {
      const nowIso = new Date().toISOString();
      const humanNow = formatHumanDate(nowIso);
      const updatedProps: GraphNode['properties'] = {
        ...targetNode.properties,
        modifiedAt: nowIso,
        lastModified: humanNow,
        status: 'Updated Locally',
        lastUpdateNote: content,
      };
      const updatedNode: GraphNode = {
        ...targetNode,
        properties: updatedProps,
      };
      await runRelateQuery(
        'MATCH (n:Document {id: $targetNodeId, scenarioId: $scenarioId}) SET n += $patch RETURN n.id AS nodeId',
        {
          scenarioId: input.scenarioId,
          targetNodeId: targetNode.id,
          patch: {
            ...updatedProps,
            propertiesJson: JSON.stringify(updatedProps),
          },
        },
        { readOnly: false }
      );
      const [updatedGraph, nudges] = await Promise.all([
        getGraphForScenario(input.scenarioId),
        getProactiveNudges(input.scenarioId),
      ]);
      return {
        graph: updatedGraph,
        nudges,
        updatedNode,
      };
    }

    const label = labelForSignal(input.signalType);
    const id = 'signal_' + randomUUID().replace(/-/g, '').slice(0, 16);
    const createdAt = new Date().toISOString();
    const properties = signalNodeProperties(input.signalType, content, createdAt);
    const coordinates = coordinatesForSignal(graph.nodes, targetNode);
    const node: GraphNode = {
      id,
      label,
      title,
      subtitle: 'Ambient signal · ' + new Date(createdAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      x: coordinates.x,
      y: coordinates.y,
      properties,
    };

    const relationshipId = 'signal_rel_' + randomUUID().replace(/-/g, '').slice(0, 16);
    const relationshipProperties = {
      since: createdAt,
      sourceFile: 'Ambient Signal Simulator',
      provenance: 'explicit' as ExtractionType,
      note: 'Created from Ambient Signal Simulator (' + input.signalType + ').',
    };
    const newNodeIsTarget = relationshipType === 'ATTENDS' && label === 'Event';
    const sourceId = newNodeIsTarget ? targetNode.id : node.id;
    const targetId = newNodeIsTarget ? node.id : targetNode.id;
    const relationship: GraphRelationship = {
      id: relationshipId,
      source: sourceId,
      target: targetId,
      type: relationshipType,
      properties: relationshipProperties,
    };

    const nodeRow = buildNodeRow(node, input.scenarioId);
    const edgeRow = {
      ...relationshipProperties,
      id: relationship.id,
      source: relationship.source,
      target: relationship.target,
      type: relationship.type,
      scenarioId: input.scenarioId,
      propertiesJson: JSON.stringify(relationshipProperties),
    };
    const createRelationship =
      newNodeIsTarget
        ? 'CREATE (target)-[r:' + relationshipType + ']->(n) SET r += $relationship '
        : 'CREATE (n)-[r:' + relationshipType + ']->(target) SET r += $relationship ';
    const statement =
      'MATCH (target {id: $targetNodeId, scenarioId: $scenarioId}) ' +
      'CREATE (n:' + label + ') SET n += $node ' +
      createRelationship +
      'RETURN n.id AS nodeId, r.id AS relationshipId';

    await runRelateQuery(
      statement,
      {
        scenarioId: input.scenarioId,
        targetNodeId: targetNode.id,
        node: nodeRow,
        relationship: edgeRow,
      },
      { readOnly: false }
    );

    const [updatedGraph, nudges] = await Promise.all([
      getGraphForScenario(input.scenarioId),
      getProactiveNudges(input.scenarioId),
    ]);
    return {
      graph: updatedGraph,
      nudges,
      createdNode: node,
      createdRelationship: relationship,
    };
  });
}

const queryStopWords = new Set([
  'a', 'about', 'after', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as',
  'at', 'be', 'before', 'between', 'by', 'can', 'could', 'did', 'do', 'does',
  'for', 'from', 'get', 'give', 'has', 'have', 'how', 'i', 'in', 'into', 'is',
  'it', 'its', 'me', 'my', 'of', 'on', 'or', 'our', 'please', 'show', 'tell',
  'that', 'the', 'their', 'them', 'there', 'these', 'they', 'this', 'those',
  'to', 'up', 'was', 'we', 'what', 'when', 'where', 'which', 'who', 'why',
  'will', 'with', 'would', 'you', 'your',
]);

function extractQuestionTerms(question: string): string[] {
  const tokens = question.normalize('NFKD').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(tokens.filter((term) => term.length > 1 && !queryStopWords.has(term)))].slice(0, 8);
}

function graphNodeFromSearchRow(row: QueryRow): GraphNode {
  return {
    id: stringField(row, 'id'),
    label: stringField(row, 'label') as NodeLabel,
    title: stringField(row, 'title'),
    subtitle: stringField(row, 'subtitle'),
    x: numberField(row, 'x'),
    y: numberField(row, 'y'),
    properties: propertiesFromJson(row.propertiesJson),
  };
}

function timestampForAnswer(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const neighborhoodSearchCypher =
  'MATCH (n)-[r]-(m) ' +
  'WHERE n.scenarioId = $scenarioId AND m.scenarioId = $scenarioId AND n.id IN $seedIds ' +
  'RETURN n.id AS seedId, n.label AS seedLabel, n.title AS seedTitle, ' +
  'm.id AS neighborId, m.label AS neighborLabel, m.title AS neighborTitle, ' +
  'r.id AS edgeId, r.type AS relationshipType, r.source AS sourceId, r.target AS targetId ' +
  'ORDER BY seedId, relationshipType, neighborId LIMIT $rowLimit';

export interface RelateQueryContextBundle {
  localAnswer: ContextQueryResult;
  subgraph: {
    matchedNodes: Array<{ id: string; label: string; title: string; subtitle: string; properties: GraphNode['properties'] }>;
    connectedPaths: string[];
    relevantNudges: Array<{ id: string; title: string; suggestion: string; pathTraceSummary: string }>;
  };
}

export async function queryRelateContextWithSubgraph(
  question: string,
  scenarioId: ScenarioId = 'presentation_prep'
): Promise<RelateQueryContextBundle> {
  const terms = extractQuestionTerms(question);
  const timestamp = timestampForAnswer();
  const searchStatements: string[] = [];
  const matchedIndexStatements: Array<{ statement: string; topScore: number }> = [];
  let hits: Array<GraphNode & { score: number }> = [];

  if (terms.length > 0) {
    const searchText = terms.join(' ');
    const searchLimit = 40;
    const searchResults = await Promise.all(
      relateSearchIndexes.map(async (index) => {
        const statement =
          'MATCH (n:' + index.label + ') ' +
          'SEARCH n IN (FULLTEXT INDEX ' + index.name +
          ' FOR $searchText LIMIT $searchLimit) SCORE AS score ' +
          'WHERE n.scenarioId = $scenarioId ' +
          'RETURN n.id AS id, n.label AS label, n.title AS title, ' +
          'n.subtitle AS subtitle, n.x AS x, n.y AS y, ' +
          'n.propertiesJson AS propertiesJson, score ' +
          'ORDER BY score DESC, id LIMIT $searchLimit';
        searchStatements.push(statement);
        const rows = await runRelateQuery(statement, {
          scenarioId,
          searchText,
          searchLimit,
        });
        const mapped = rows.map((row) => ({
          ...graphNodeFromSearchRow(row),
          score: numberField(row, 'score'),
        }));
        if (mapped.length > 0) {
          matchedIndexStatements.push({
            statement,
            topScore: mapped[0].score,
          });
        }
        return mapped;
      })
    );
    const uniqueHits = new Map<string, GraphNode & { score: number }>();
    for (const hit of searchResults.flat()) {
      const current = uniqueHits.get(hit.id);
      if (!current || hit.score > current.score) uniqueHits.set(hit.id, hit);
    }
    hits = [...uniqueHits.values()].sort(
      (left, right) => right.score - left.score || left.id.localeCompare(right.id)
    );
  } else {
    const statement =
      'MATCH (n) WHERE n.scenarioId = $scenarioId ' +
      'RETURN n.id AS id, n.label AS label, n.title AS title, ' +
      'n.subtitle AS subtitle, n.x AS x, n.y AS y, ' +
      'n.propertiesJson AS propertiesJson, 0 AS score ' +
      'ORDER BY id LIMIT $searchLimit';
    searchStatements.push(statement);
    const rows = await runRelateQuery(statement, { scenarioId, searchLimit: 5 });
    hits = rows.map((row) => ({ ...graphNodeFromSearchRow(row), score: 0 }));
  }

  const [traversalRows, nudges] = await Promise.all([
    hits.length > 0
      ? runRelateQuery(neighborhoodSearchCypher, {
          scenarioId,
          seedIds: hits.slice(0, 5).map((hit) => hit.id),
          rowLimit: 40,
        })
      : Promise.resolve([] as QueryRow[]),
    getProactiveNudges(scenarioId),
  ]);

  const relatedIds = new Set(hits.slice(0, 5).map((hit) => hit.id));
  for (const row of traversalRows) {
    relatedIds.add(stringField(row, 'seedId'));
    relatedIds.add(stringField(row, 'neighborId'));
  }
  const relevantNudges = nudges
    .filter((nudge) => nudge.relatedNodeIds.some((id) => relatedIds.has(id)))
    .slice(0, 3);

  const citedNodes = new Map<string, { id: string; label: string; title: string }>();
  for (const hit of hits.slice(0, 4)) {
    citedNodes.set(hit.id, { id: hit.id, label: hit.label, title: hit.title });
  }
  for (const row of traversalRows) {
    const seedId = stringField(row, 'seedId');
    const neighborId = stringField(row, 'neighborId');
    citedNodes.set(seedId, {
      id: seedId,
      label: stringField(row, 'seedLabel'),
      title: stringField(row, 'seedTitle'),
    });
    citedNodes.set(neighborId, {
      id: neighborId,
      label: stringField(row, 'neighborLabel'),
      title: stringField(row, 'neighborTitle'),
    });
  }

  const edgePaths = new Map<string, string>();
  for (const row of traversalRows) {
    const edgeId = stringField(row, 'edgeId');
    const sourceId = stringField(row, 'sourceId');
    const targetId = stringField(row, 'targetId');
    const source = citedNodes.get(sourceId);
    const target = citedNodes.get(targetId);
    if (!source || !target) continue;
    const key = edgeId || sourceId + ':' + stringField(row, 'relationshipType') + ':' + targetId;
    edgePaths.set(
      key,
      source.title + ' -[' + stringField(row, 'relationshipType') + ']-> ' + target.title
    );
  }

  const topHits = hits.slice(0, 4);
  const answerParts: string[] = [];
  if (topHits.length > 0) {
    const first = topHits[0];
    const otherHits = topHits.slice(1).map((hit) => hit.title);
    answerParts.push(
      'Found **' + first.label + ': ' + first.title + '**' +
      (otherHits.length ? ', with related matches: ' + otherHits.join(', ') : '') + '.'
    );
  } else if (terms.length > 0) {
    answerParts.push(
      'No matching graph record found for "' + terms.join(' ') +
      '" in the ' + scenarioId.replace(/_/g, ' ') + ' scenario.'
    );
  } else {
    answerParts.push(
      'Ask about a meeting, document, stakeholder, task, or project in your local graph.'
    );
  }

  const paths = [...edgePaths.values()].slice(0, 5);
  if (paths.length > 0) {
    answerParts.push('**Connected paths:** ' + paths.join('; ').replace(/\.+$/, '') + '.');
  }
  for (const nudge of relevantNudges.slice(0, 2)) {
    answerParts.push('**Readiness risk:** ' + nudge.title + ' — ' + nudge.suggestion.replace(/\.+$/, '') + '.');
  }

  const executed: string[] = [];
  if (matchedIndexStatements.length > 0) {
    matchedIndexStatements
      .sort((a, b) => b.topScore - a.topScore)
      .slice(0, 2)
      .forEach((entry) => executed.push(entry.statement));
  } else if (searchStatements.length > 0) {
    executed.push(searchStatements[0]);
  }
  if (traversalRows.length > 0) executed.push(neighborhoodSearchCypher);
  if (relevantNudges[0]) executed.push(relevantNudges[0].cypherPattern);

  const localAnswer: ContextQueryResult = {
    answer: answerParts.join('\n\n'),
    source: 'local-graph',
    referencedNodeIds: [...citedNodes.keys()].slice(0, 12),
    cypherExecuted: executed.join('\n\n'),
    timestamp,
  };

  return {
    localAnswer,
    subgraph: {
      matchedNodes: hits.slice(0, 6).map((hit) => ({
        id: hit.id,
        label: hit.label,
        title: hit.title,
        subtitle: hit.subtitle,
        properties: hit.properties,
      })),
      connectedPaths: [...edgePaths.values()].slice(0, 12),
      relevantNudges: relevantNudges.map((nudge) => ({
        id: nudge.id,
        title: nudge.title,
        suggestion: nudge.suggestion,
        pathTraceSummary: nudge.pathTraceSummary,
      })),
    },
  };
}

export async function createRelateLocalAnswer(
  question: string,
  scenarioId: ScenarioId = 'presentation_prep'
): Promise<ContextQueryResult> {
  const { localAnswer } = await queryRelateContextWithSubgraph(question, scenarioId);
  return localAnswer;
}

interface WorkspaceFile {
  absolutePath: string;
  relativePath: string;
  content: string;
  modifiedAt: string;
}

interface ParsedCalendarEvent {
  uid: string;
  title: string;
  startsAt?: string;
  endsAt?: string;
  description: string;
  location: string;
  attendees: string[];
}

interface ScannedMarkdown {
  node: GraphNode;
  tasks: GraphNode[];
}

function stableScanId(prefix: string, value: string): string {
  const digest = createHash('sha1').update(value).digest('hex').slice(0, 16);
  return prefix + '_' + digest;
}

const IGNORED_SCAN_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.venv',
  'venv',
]);
const MAX_SCAN_DEPTH = 6;
const MAX_SCAN_FILES = 200;

async function collectWorkspaceFiles(workspaceRoot: string): Promise<string[]> {
  const found: string[] = [];
  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > MAX_SCAN_DEPTH || found.length >= MAX_SCAN_FILES) return;
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (found.length >= MAX_SCAN_FILES) break;
      const absolutePath = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || IGNORED_SCAN_DIRS.has(entry.name)) continue;
        await visit(absolutePath, depth + 1);
      } else if (entry.isFile() && ['.ics', '.md'].includes(extname(entry.name).toLowerCase())) {
        found.push(absolutePath);
      }
    }
  }
  await visit(workspaceRoot, 0);
  return found.sort();
}

async function readWorkspaceFiles(workspaceRoot: string): Promise<WorkspaceFile[]> {
  const paths = await collectWorkspaceFiles(workspaceRoot);
  const files: WorkspaceFile[] = [];
  for (const absolutePath of paths) {
    const details = await stat(absolutePath);
    if (details.size > 2 * 1024 * 1024) {
      throw new RelateInputError('Workspace file exceeds the 2 MB scan limit: ' + relative(workspaceRoot, absolutePath));
    }
    const content = await readFile(absolutePath, 'utf8');
    files.push({
      absolutePath,
      relativePath: relative(workspaceRoot, absolutePath).split(sep).join('/'),
      content,
      modifiedAt: details.mtime.toISOString(),
    });
  }
  return files;
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\[nN]/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function unfoldIcs(content: string): string {
  return content.replace(/\r?\n[ \t]/g, '');
}

function icsProperty(block: string, propertyName: string): string {
  const line = block.split(/\r?\n/).find((candidate) => {
    const colon = candidate.indexOf(':');
    if (colon < 0) return false;
    const name = candidate.slice(0, colon).split(';')[0].toUpperCase();
    return name === propertyName;
  });
  if (!line) return '';
  return unescapeIcs(line.slice(line.indexOf(':') + 1).trim());
}

function parseIcsDate(value: string): string | undefined {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4] ?? 0);
  const minute = Number(match[5] ?? 0);
  const second = Number(match[6] ?? 0);
  return new Date(Date.UTC(year, month, day, hour, minute, second)).toISOString();
}

function parseIcsAttendees(block: string): string[] {
  const attendees: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!/^ATTENDEE[;:]/i.test(line)) continue;
    const cnMatch = line.match(/CN=(?:"([^"]+)"|([^;:]+))/i);
    if (cnMatch) {
      const name = unescapeIcs((cnMatch[1] ?? cnMatch[2] ?? '').trim());
      if (name.length >= 2) {
        attendees.push(name);
        continue;
      }
    }
    const mailMatch = line.match(/mailto:([^@\s]+)/i);
    if (mailMatch?.[1]) {
      const name = mailMatch[1]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
        .trim();
      if (name.length >= 2) attendees.push(name);
    }
  }
  return [...new Set(attendees)];
}

function formatStartsInLabel(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms)) return formatHumanDate(iso);
  if (ms <= 0) return formatHumanDate(iso);
  const totalMinutes = Math.round(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days >= 1) return `${days}d ${hours}h`;
  if (hours >= 1) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${Math.max(1, minutes)}m`;
}

function parseCalendarEvents(content: string): ParsedCalendarEvent[] {
  const unfolded = unfoldIcs(content);
  const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi) ?? [];
  return blocks.map((block, index) => {
    const rawStart = icsProperty(block, 'DTSTART');
    const rawEnd = icsProperty(block, 'DTEND');
    return {
      uid: icsProperty(block, 'UID') || 'event-' + index,
      title: icsProperty(block, 'SUMMARY') || 'Untitled calendar event',
      startsAt: parseIcsDate(rawStart),
      endsAt: parseIcsDate(rawEnd),
      description: icsProperty(block, 'DESCRIPTION'),
      location: icsProperty(block, 'LOCATION'),
      attendees: parseIcsAttendees(block),
    };
  });
}

function extractMarkdownTitle(content: string, relativePath: string): string {
  const heading = content.match(/^\s*#\s+(.+)$/m);
  return heading?.[1]?.trim() || basename(relativePath, '.md').replace(/[_-]+/g, ' ');
}

function extractMarkdownAuthors(content: string): string[] {
  const matches = content.matchAll(/^\s*(?:Author|From|Owner)\s*:\s*(.+)$/gim);
  const authors: string[] = [];
  for (const match of matches) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    for (const part of raw.split(/,|&/)) {
      const cleaned = part.trim();
      if (cleaned.length >= 2) authors.push(cleaned);
    }
  }
  return authors;
}

function extractActionLines(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*(?:[-*]\s*)?(?:TODO|ACTION)\s*[:\-]?\s*(.+)$/i)?.[1]?.trim())
    .filter((line): line is string => Boolean(line));
}

function matchingNodes(
  text: string,
  sourceId: string,
  candidates: GraphNode[]
): GraphNode[] {
  const normalized = text.toLowerCase();
  const matches = new Map<string, GraphNode>();
  for (const candidate of candidates) {
    if (candidate.id === sourceId) continue;
    const path = candidate.properties.path;
    const names = [
      candidate.title,
      typeof path === 'string' ? basename(path) : '',
    ].filter((name) => name.length >= 3);
    if (names.some((name) => normalized.includes(name.toLowerCase()))) {
      matches.set(candidate.id, candidate);
    }
  }
  return [...matches.values()];
}

function makeScannedRelationship(
  scenarioId: ScenarioId,
  source: string,
  target: string,
  type: GraphRelationship['type'],
  filePath: string,
  modifiedAt: string,
  provenance: ExtractionType = 'extracted'
): GraphRelationship {
  const id = stableScanId('scan_rel', scenarioId + ':' + type + ':' + source + ':' + target);
  return {
    id,
    source,
    target,
    type,
    properties: {
      since: modifiedAt,
      sourceFile: filePath,
      provenance,
      note: 'Scanned from ' + filePath + ' (' + provenance + ')',
    },
  };
}

function scanNodeRow(node: GraphNode, scenarioId: ScenarioId): Record<string, unknown> {
  return {
    ...node.properties,
    id: node.id,
    label: node.label,
    scenarioId,
    title: node.title,
    subtitle: node.subtitle,
    x: node.x,
    y: node.y,
    propertiesJson: JSON.stringify(node.properties),
  };
}

function scanRelationshipRow(
  relationship: GraphRelationship,
  scenarioId: ScenarioId
): Record<string, unknown> {
  return {
    ...relationship.properties,
    id: relationship.id,
    source: relationship.source,
    target: relationship.target,
    type: relationship.type,
    scenarioId,
    propertiesJson: JSON.stringify(relationship.properties),
  };
}

function expandWorkspacePath(workspacePath: string): string {
  const trimmed = workspacePath.trim();
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return join(homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export async function scanLocalWorkspace(
  scenarioId: ScenarioId,
  workspacePath?: string
): Promise<AmbientScanResult> {
  const expanded = workspacePath ? expandWorkspacePath(workspacePath) : undefined;
  const workspaceRoot = expanded
    ? resolve(isAbsolute(expanded) ? expanded : resolve(projectRoot, expanded))
    : resolve(projectRoot, 'sample_workspace');
  let rootInfo;
  try {
    rootInfo = await stat(workspaceRoot);
  } catch {
    throw new RelateInputError('Workspace folder was not found: ' + workspaceRoot);
  }
  if (!rootInfo.isDirectory()) {
    throw new RelateInputError('workspacePath must point to a directory.');
  }

  return serializeWrite(async () => {
    const files = await readWorkspaceFiles(workspaceRoot);
    const graph = await getGraphForScenario(scenarioId);
    const scannedFiles = files.map((file) => file.relativePath);
    const plannedNodes: GraphNode[] = [];
    const markdownRecords: ScannedMarkdown[] = [];
    const calendarRecords: Array<{
      node: GraphNode;
      description: string;
      attendees: string[];
      file: WorkspaceFile;
    }> = [];
    const placedNodes = [...graph.nodes];

    const coordinates = (id: string, text: string): { x: number; y: number } => {
      const existing = graph.nodes.find((node) => node.id === id);
      if (existing) return { x: existing.x, y: existing.y };
      const anchor =
        matchingNodes(text, id, graph.nodes)[0] ??
        placedNodes[0] ??
        ({ x: 380, y: 220 } as GraphNode);
      return coordinatesForSignal(placedNodes, anchor);
    };

    const ensureScannedPerson = (
      personName: string,
      file: WorkspaceFile
    ): GraphNode => {
      const normalized = personName.trim().toLowerCase();
      const existing = placedNodes.find(
        (n) =>
          n.label === 'Person' &&
          (n.title.toLowerCase().includes(normalized) ||
            normalized.includes(n.title.toLowerCase()))
      );
      if (existing) return existing;

      const id = stableScanId('scan_person', scenarioId + ':' + normalized);
      const pos = coordinates(id, personName);
      const personNode: GraphNode = {
        id,
        label: 'Person',
        title: personName.trim(),
        subtitle: 'Stakeholder · ' + file.relativePath,
        x: pos.x,
        y: pos.y,
        properties: {
          sourceFile: file.relativePath,
          provenance: 'extracted',
          modifiedAt: file.modifiedAt,
        },
      };
      plannedNodes.push(personNode);
      placedNodes.push(personNode);
      return personNode;
    };

    for (const file of files.filter((entry) => extname(entry.relativePath).toLowerCase() === '.ics')) {
      for (const event of parseCalendarEvents(file.content)) {
        const id = stableScanId('scan_event', scenarioId + ':' + file.relativePath + ':' + event.uid);
        const eventText = [event.title, event.description, event.location].join(' ');
        const position = coordinates(id, eventText);
        const properties: GraphNode['properties'] = {
          sourcePath: file.relativePath,
          sourceFile: file.relativePath,
          provenance: 'extracted',
          uid: event.uid,
          description: event.description,
          content: eventText,
          location: event.location,
          modifiedAt: file.modifiedAt,
          lastModified: formatHumanDate(file.modifiedAt),
          calendar: 'Local .ics',
        };
        if (event.startsAt) {
          properties.startsAt = event.startsAt;
          properties.startsIn = formatStartsInLabel(event.startsAt);
        }
        if (event.endsAt) properties.endsAt = event.endsAt;
        const node: GraphNode = {
          id,
          label: 'Event',
          title: event.title,
          subtitle: event.startsAt
            ? formatHumanDate(event.startsAt) + (event.location ? ' · ' + event.location : '')
            : file.relativePath,
          x: position.x,
          y: position.y,
          properties,
        };
        plannedNodes.push(node);
        placedNodes.push(node);
        calendarRecords.push({
          node,
          description: eventText,
          attendees: event.attendees,
          file,
        });
      }
    }

    for (const file of files.filter((entry) => extname(entry.relativePath).toLowerCase() === '.md')) {
      const title = extractMarkdownTitle(file.content, file.relativePath);
      const actions = extractActionLines(file.content);
      const id = stableScanId('scan_doc', scenarioId + ':' + file.relativePath);
      const position = coordinates(id, file.content);
      const properties: GraphNode['properties'] = {
        path: file.relativePath,
        sourcePath: file.relativePath,
        sourceFile: file.relativePath,
        provenance: 'extracted',
        modifiedAt: file.modifiedAt,
        lastModified: formatHumanDate(file.modifiedAt),
        status: actions.length ? 'Needs Review' : 'Scanned from Workspace',
        wordCount: file.content.trim().split(/\s+/).filter(Boolean).length,
        actionItems: actions.length,
        content: file.content,
      };
      const document: GraphNode = {
        id,
        label: 'Document',
        title,
        subtitle: file.relativePath,
        x: position.x,
        y: position.y,
        properties,
      };
      plannedNodes.push(document);
      placedNodes.push(document);

      const tasks = actions.map((action, index) => {
        const taskId = stableScanId('scan_task', scenarioId + ':' + file.relativePath + ':' + index);
        const taskPosition = coordinates(taskId, action + ' ' + file.content);
        const taskProperties: GraphNode['properties'] = {
          sourcePath: file.relativePath,
          sourceFile: file.relativePath,
          provenance: 'extracted',
          sourceDocumentId: id,
          actionLine: action,
          content: action,
          modifiedAt: file.modifiedAt,
          status: 'Open',
          priority: 'Medium',
        };
        const task: GraphNode = {
          id: taskId,
          label: 'Task',
          title: action,
          subtitle: 'Action from ' + file.relativePath,
          x: taskPosition.x,
          y: taskPosition.y,
          properties: taskProperties,
        };
        plannedNodes.push(task);
        placedNodes.push(task);
        return task;
      });
      markdownRecords.push({ node: document, tasks });
    }

    const allNodes = [...graph.nodes, ...plannedNodes];
    const relationships = new Map<string, GraphRelationship>();

    const addRelationship = (
      source: string,
      target: string,
      type: GraphRelationship['type'],
      file: WorkspaceFile,
      provenance: ExtractionType = 'extracted'
    ) => {
      if (source === target) return;
      const relationship = makeScannedRelationship(
        scenarioId,
        source,
        target,
        type,
        file.relativePath,
        file.modifiedAt,
        provenance
      );
      relationships.set(relationship.id, relationship);
    };

    for (const record of calendarRecords) {
      for (const attendeeName of record.attendees) {
        const person = ensureScannedPerson(attendeeName, record.file);
        addRelationship(person.id, record.node.id, 'ATTENDS', record.file, 'extracted');
      }
      const targets = matchingNodes(record.description, record.node.id, placedNodes);
      for (const target of targets) {
        addRelationship(record.node.id, target.id, 'MENTIONS', record.file, 'inferred');
        if (target.label === 'Project') {
          addRelationship(target.id, record.node.id, 'PREPARES_FOR', record.file, 'inferred');
        }
      }
    }

    for (const record of markdownRecords) {
      const file = files.find((entry) => entry.relativePath === record.node.properties.sourcePath);
      if (!file) continue;
      const content = String(record.node.properties.content ?? '');
      const authors = extractMarkdownAuthors(content);
      const authorPersonIds = new Set<string>();
      for (const authorName of authors) {
        const person = ensureScannedPerson(authorName, file);
        addRelationship(record.node.id, person.id, 'AUTHORED_BY', file, 'extracted');
        authorPersonIds.add(person.id);
      }

      const targets = matchingNodes(content, record.node.id, placedNodes);
      for (const target of targets) {
        if (!authorPersonIds.has(target.id)) {
          addRelationship(record.node.id, target.id, 'MENTIONS', file, 'inferred');
        }
        if (target.label === 'Event') {
          addRelationship(record.node.id, target.id, 'PREPARES_FOR', file, 'extracted');
        }
        if (record.tasks.length > 0 && target.label === 'Document') {
          addRelationship(record.node.id, target.id, 'NEEDS_REVIEW', file, 'extracted');
        }
      }
      for (const task of record.tasks) {
        addRelationship(task.id, record.node.id, 'NEEDS_REVIEW', file, 'extracted');
        const taskTargets = matchingNodes(
          task.title,
          task.id,
          [...graph.nodes, ...calendarRecords.map((item) => item.node)]
        );
        for (const target of taskTargets) {
          addRelationship(task.id, target.id, 'MENTIONS', file, 'inferred');
        }
      }
    }

    const nodeLabels: readonly NodeLabel[] = ['Event', 'Document', 'Person', 'Task', 'Project'];
    let addedOrUpdatedNodes = 0;
    for (const label of nodeLabels) {
      const rows = plannedNodes
        .filter((node) => node.label === label)
        .map((node) => scanNodeRow(node, scenarioId));
      if (!rows.length) continue;
      const result = await runRelateQuery(
        'UNWIND $rows AS row MERGE (n:' + label +
          ' {id: row.id, scenarioId: row.scenarioId}) SET n += row RETURN count(n) AS processed',
        { rows },
        { readOnly: false }
      );
      addedOrUpdatedNodes += Number(result[0]?.processed ?? 0);
    }

    let addedOrUpdatedEdges = 0;
    const relationshipTypes: readonly GraphRelationship['type'][] = [
      'ATTENDS',
      'AUTHORED_BY',
      'MENTIONS',
      'NEEDS_REVIEW',
      'PREPARES_FOR',
    ];
    for (const type of relationshipTypes) {
      const rows = [...relationships.values()]
        .filter((relationship) => relationship.type === type)
        .map((relationship) => scanRelationshipRow(relationship, scenarioId));
      if (!rows.length) continue;
      const statement =
        'UNWIND $rows AS row ' +
        'MATCH (source {id: row.source, scenarioId: row.scenarioId}) ' +
        'MATCH (target {id: row.target, scenarioId: row.scenarioId}) ' +
        'MERGE (source)-[r:' + type + ' {id: row.id}]->(target) ' +
        'SET r += row RETURN count(r) AS processed';
      const result = await runRelateQuery(statement, { rows }, { readOnly: false });
      addedOrUpdatedEdges += Number(result[0]?.processed ?? 0);
    }

    const [updatedGraph, nudges] = await Promise.all([
      getGraphForScenario(scenarioId),
      getProactiveNudges(scenarioId),
    ]);
    return {
      scannedFiles,
      addedOrUpdatedNodes,
      addedOrUpdatedEdges,
      graph: updatedGraph,
      nudges,
    };
  });
}

export async function getRelateHealth(): Promise<RelateHealth> {
  let version: string;
  try {
    version = await runRelate(['--version']);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Relate CLI unavailable';
    return {
      ok: false,
      relate: { available: false, error: message },
      database: { available: false, path: databasePath, error: 'Relate CLI is unavailable.' },
    };
  }

  try {
    const countRows = await runRelateQuery(
      'MATCH (n) WITH count(n) AS nodeCount OPTIONAL MATCH ()-[r]->() RETURN nodeCount, count(r) AS relationshipCount'
    );

    return {
      ok: true,
      relate: { available: true, version },
      database: {
        available: true,
        path: databasePath,
        nodeCount: numberField(countRows[0] ?? {}, 'nodeCount'),
        relationshipCount: numberField(countRows[0] ?? {}, 'relationshipCount'),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Relate database unavailable';
    return {
      ok: false,
      relate: { available: true, version },
      database: { available: false, path: databasePath, error: message },
    };
  }
}
