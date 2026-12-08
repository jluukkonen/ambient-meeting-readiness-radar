import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type {
  AmbientMutationResult,
  AmbientResolveInput,
  ContextQueryResult,
  EvidenceItem,
  ExtractionType,
  GraphData,
  GraphNode,
  GraphRelationship,
  NodeLabel,
  PathTraceStep,
  ProactiveNudge,
  RelationshipType,
} from '../src/data/mockGraphService';
import { extractTextFromFilePath } from './documentExtractor';

type QueryRow = Record<string, unknown>;

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const personalDbPath = resolve(projectRoot, 'data', 'personal.rl');
const relateEnv = {
  ...process.env,
  PATH: [join(homedir(), '.local', 'bin'), process.env.PATH ?? ''].filter(Boolean).join(delimiter),
};
const relateBinary = process.env.RELATE_BIN || 'relate';
const PERSONAL_SCENARIO = 'personal';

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

export interface PersonalCaptureInput {
  text?: string;
  file?: {
    name: string;
    mimeType?: string;
    size?: number;
    lastModified?: string;
    textContent?: string;
  };
  projectId?: string;
  eventId?: string;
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

export class PersonalInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PersonalInputError';
  }
}

let personalWriteQueue: Promise<void> = Promise.resolve();
let personalInitialized = false;

function serializePersonalWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = personalWriteQueue.then(operation, operation);
  personalWriteQueue = result.then(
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

function runOsaScript(script: string, language: 'AppleScript' | 'JavaScript' = 'JavaScript'): Promise<string> {
  return new Promise((resolveOutput, reject) => {
    const args = language === 'JavaScript' ? ['-l', 'JavaScript', '-e', script] : ['-e', script];
    execFile(
      'osascript',
      args,
      {
        encoding: 'utf8',
        timeout: 25_000,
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
  const parsed: unknown = JSON.parse(stdout);
  if (Array.isArray(parsed)) return parsed.filter(isRecord);
  if (isRecord(parsed) && Array.isArray(parsed.data)) return parsed.data.filter(isRecord);
  return [];
}

async function runPersonalQuery(
  statement: string,
  parameters: Record<string, unknown> = {},
  options: { readOnly?: boolean } = {}
): Promise<QueryRow[]> {
  const args = ['--database', personalDbPath];
  if (options.readOnly !== false) args.push('--read-only');
  args.push('--json', '--max-rows', '0');

  for (const [name, value] of Object.entries(parameters)) {
    const jsonValue = JSON.stringify(value);
    if (jsonValue === undefined) continue;
    args.push('--param', `${name}=${jsonValue}`);
  }
  args.push(statement);
  const stdout = await runRelate(args);
  return parseRows(stdout);
}

const personalIndexes = [
  {
    label: 'Event',
    name: 'personal_event_search',
    statement: 'CREATE FULLTEXT INDEX personal_event_search IF NOT EXISTS FOR (n:Event) ON EACH [n.title, n.subtitle, n.content]',
  },
  {
    label: 'Document',
    name: 'personal_document_search',
    statement: 'CREATE FULLTEXT INDEX personal_document_search IF NOT EXISTS FOR (n:Document) ON EACH [n.title, n.subtitle, n.content]',
  },
  {
    label: 'Person',
    name: 'personal_person_search',
    statement: 'CREATE FULLTEXT INDEX personal_person_search IF NOT EXISTS FOR (n:Person) ON EACH [n.title, n.subtitle, n.email]',
  },
  {
    label: 'Task',
    name: 'personal_task_search',
    statement: 'CREATE FULLTEXT INDEX personal_task_search IF NOT EXISTS FOR (n:Task) ON EACH [n.title, n.subtitle, n.content]',
  },
  {
    label: 'Project',
    name: 'personal_project_search',
    statement: 'CREATE FULLTEXT INDEX personal_project_search IF NOT EXISTS FOR (n:Project) ON EACH [n.title, n.subtitle, n.content]',
  },
] as const;

async function ensurePersonalStoreReady(): Promise<void> {
  if (personalInitialized) return;
  await serializePersonalWrite(async () => {
    if (personalInitialized) return;
    mkdirSync(dirname(personalDbPath), { recursive: true });
    for (const idx of personalIndexes) {
      await runPersonalQuery(idx.statement, {}, { readOnly: false });
    }
    personalInitialized = true;
  });
}

function stringField(row: QueryRow, key: string): string {
  const value = row[key];
  if (typeof value === 'string') return value;
  return value == null ? '' : String(value);
}

function optionalStringField(row: QueryRow, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function numberField(row: QueryRow, key: string): number {
  const value = row[key];
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function propertiesFromJson(value: unknown): GraphNode['properties'] {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? (parsed as GraphNode['properties']) : {};
  } catch {
    return {};
  }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function formatHumanDate(value: string): string {
  if (!ISO_RE.test(value.trim())) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatStartsIn(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return formatHumanDate(iso);
  const mins = Math.round(ms / 60_000);
  const days = Math.floor(mins / (60 * 24));
  const hours = Math.floor((mins % (60 * 24)) / 60);
  const remMins = mins % 60;
  if (days >= 1) return `${days}d ${hours}h`;
  if (hours >= 1) return `${hours}h ${String(remMins).padStart(2, '0')}m`;
  return `${Math.max(1, remMins)}m`;
}

function stableId(prefix: string, seed: string): string {
  return prefix + '_' + createHash('sha1').update(seed).digest('hex').slice(0, 14);
}

function pickCoordinates(existing: GraphNode[], anchor?: GraphNode): { x: number; y: number } {
  const cx = anchor?.x ?? 380;
  const cy = anchor?.y ?? 220;
  const radii = [165, 220, 280, 340, 410];
  let best = { x: cx, y: cy };
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const radius of radii) {
    for (let step = 0; step < 16; step++) {
      const angle = (Math.PI * 2 * step) / 16;
      const x = Math.round(cx + Math.cos(angle) * radius);
      const y = Math.round(cy + Math.sin(angle) * radius);
      const nearest = existing.reduce(
        (min, node) => Math.min(min, Math.hypot(node.x - x, node.y - y)),
        Number.POSITIVE_INFINITY
      );
      const score = nearest - radius * 0.08;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

async function getPersonalGraph(): Promise<GraphData> {
  await ensurePersonalStoreReady();
  const [nodeRows, relRows] = await Promise.all([
    runPersonalQuery(
      `MATCH (n)
       WHERE n.scenarioId = $scenarioId
       RETURN n.id AS id, n.label AS label, n.title AS title,
              n.subtitle AS subtitle, n.x AS x, n.y AS y,
              n.propertiesJson AS propertiesJson
       ORDER BY id`,
      { scenarioId: PERSONAL_SCENARIO }
    ),
    runPersonalQuery(
      `MATCH ()-[r]->()
       WHERE r.scenarioId = $scenarioId
       RETURN r.id AS id, r.source AS source, r.target AS target,
              r.type AS type, r.propertiesJson AS propertiesJson
       ORDER BY id`,
      { scenarioId: PERSONAL_SCENARIO }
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

  const relationships: GraphRelationship[] = relRows.map((row) => ({
    id: stringField(row, 'id'),
    source: stringField(row, 'source'),
    target: stringField(row, 'target'),
    type: stringField(row, 'type') as RelationshipType,
    properties: propertiesFromJson(row.propertiesJson),
  }));

  return { nodes, relationships };
}

async function getPersonalProjects(graph: GraphData): Promise<PersonalProjectSummary[]> {
  const projects = graph.nodes.filter((n) => n.label === 'Project');
  const peopleById = new Map(
    graph.nodes.filter((n) => n.label === 'Person').map((p) => [p.id, p])
  );

  return projects.map((proj) => {
    const watchedIds = graph.relationships
      .filter((r) => r.type === 'WORKS_ON' && r.target === proj.id)
      .map((r) => r.source);
    const watchedPeople = watchedIds
      .map((id) => peopleById.get(id))
      .filter((p): p is GraphNode => Boolean(p))
      .map((p) => ({
        id: p.id,
        name: p.title,
        email: typeof p.properties.email === 'string' ? p.properties.email : undefined,
      }));
    return {
      id: proj.id,
      title: proj.title,
      description: String(proj.properties.description ?? proj.subtitle ?? ''),
      watchedPeople,
    };
  });
}

const personalProjectEmailPattern = `MATCH (email:Document)-[auth:AUTHORED_BY]->(person:Person)-[works:WORKS_ON]->(project:Project)
WHERE email.scenarioId = $scenarioId
  AND coalesce(email.resolved, false) = false
OPTIONAL MATCH (person)-[att:ATTENDS]->(event:Event)
WHERE event.scenarioId = $scenarioId
RETURN email.id AS emailId, email.title AS emailTitle,
       email.modifiedAt AS emailModifiedAt, email.sourceFile AS emailSource,
       person.id AS personId, person.title AS personTitle, person.email AS personEmail,
       project.id AS projectId, project.title AS projectTitle,
       event.id AS eventId, event.title AS eventTitle, event.startsAt AS eventStartsAt,
       auth.id AS authId, works.id AS worksId, att.id AS attId
ORDER BY email.modifiedAt DESC LIMIT 50`;

const personalOpenTaskPattern = `MATCH (task:Task)
WHERE task.scenarioId = $scenarioId
  AND coalesce(task.status, 'Open') <> 'Done'
  AND coalesce(task.resolved, false) = false
OPTIONAL MATCH (task)-[rel:BLOCKS|MENTIONS|PREPARES_FOR]->(target)
WHERE target.scenarioId = $scenarioId
RETURN task.id AS taskId, task.title AS taskTitle,
       task.priority AS taskPriority, task.modifiedAt AS taskModifiedAt,
       task.sourceFile AS taskSource,
       rel.id AS relId, type(rel) AS relType,
       target.id AS targetId, target.title AS targetTitle,
       labels(target) AS targetLabels, target.startsAt AS targetStartsAt
ORDER BY task.modifiedAt DESC LIMIT 50`;

const personalStaleDocPattern = `MATCH (event:Event)<-[attends:ATTENDS]-(person:Person)<-[authorRel:AUTHORED_BY|MENTIONS]-(feedback:Document)-[review:NEEDS_REVIEW]->(deck:Document)-[prepares:PREPARES_FOR]->(event)
WHERE event.scenarioId = $scenarioId
  AND feedback.modifiedAt IS NOT NULL
  AND deck.modifiedAt IS NOT NULL
  AND feedback.modifiedAt > deck.modifiedAt
  AND coalesce(feedback.resolved, false) = false
RETURN event.id AS eventId, event.title AS eventTitle, event.startsAt AS eventStartsAt,
       person.id AS personId, person.title AS personTitle,
       feedback.id AS feedbackId, feedback.title AS feedbackTitle,
       feedback.modifiedAt AS feedbackModifiedAt, feedback.sourceFile AS feedbackSource,
       deck.id AS deckId, deck.title AS deckTitle,
       deck.modifiedAt AS deckModifiedAt, deck.sourceFile AS deckSource,
       type(authorRel) AS authorRelType, authorRel.id AS authorRelId,
       attends.id AS attendsId, review.id AS reviewId, prepares.id AS preparesId
ORDER BY feedback.modifiedAt DESC LIMIT 30`;

async function getPersonalNudges(): Promise<ProactiveNudge[]> {
  await ensurePersonalStoreReady();
  const params = { scenarioId: PERSONAL_SCENARIO };
  const [projectEmailRows, taskRows, staleRows] = await Promise.all([
    runPersonalQuery(personalProjectEmailPattern, params),
    runPersonalQuery(personalOpenTaskPattern, params),
    runPersonalQuery(personalStaleDocPattern, params),
  ]);

  const nudges: ProactiveNudge[] = [];
  const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // 1. Stale files after stakeholder feedback
  for (const row of staleRows) {
    const eventId = stringField(row, 'eventId');
    const eventTitle = stringField(row, 'eventTitle');
    const personId = stringField(row, 'personId');
    const personTitle = stringField(row, 'personTitle');
    const feedbackId = stringField(row, 'feedbackId');
    const feedbackTitle = stringField(row, 'feedbackTitle');
    const deckId = stringField(row, 'deckId');
    const deckTitle = stringField(row, 'deckTitle');
    const authorRelType = (stringField(row, 'authorRelType') === 'AUTHORED_BY'
      ? 'AUTHORED_BY'
      : 'MENTIONS') as RelationshipType;

    nudges.push({
      id: `personal_stale_${deckId}_${feedbackId}`,
      scenarioId: 'presentation_prep',
      priority: 'High',
      title: `${deckTitle} hasn't been updated since ${personTitle}'s note`,
      suggestion: `${feedbackTitle} (${formatHumanDate(stringField(row, 'feedbackModifiedAt'))}) is newer than ${deckTitle} (${formatHumanDate(stringField(row, 'deckModifiedAt'))}) before ${eventTitle}.`,
      detectedAt: nowLabel,
      primaryNodeId: deckId,
      meetingId: eventId,
      meetingTitle: eventTitle,
      relatedNodeIds: [eventId, personId, feedbackId, deckId],
      relatedEdgeIds: [
        stringField(row, 'attendsId'),
        stringField(row, 'authorRelId'),
        stringField(row, 'reviewId'),
        stringField(row, 'preparesId'),
      ].filter(Boolean),
      pathTraceSummary: `Event: ${eventTitle} <- ATTENDS <- ${personTitle} <- ${authorRelType} <- ${feedbackTitle} -> NEEDS_REVIEW -> ${deckTitle}`,
      pathTraceSteps: [
        { nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle, viaRelationship: 'ATTENDS' },
        { nodeId: personId, nodeLabel: 'Person', nodeTitle: personTitle, viaRelationship: authorRelType },
        { nodeId: feedbackId, nodeLabel: 'Document', nodeTitle: feedbackTitle, viaRelationship: 'NEEDS_REVIEW' },
        { nodeId: deckId, nodeLabel: 'Document', nodeTitle: deckTitle },
      ],
      cypherPattern: personalStaleDocPattern,
      suggestedQuestion: `What changed in ${feedbackTitle} for ${eventTitle}?`,
      evidence: [
        {
          label: 'Newer feedback received',
          detail: `${feedbackTitle} from ${personTitle}`,
          sourceFile: stringField(row, 'feedbackSource') || feedbackTitle,
          timestamp: formatHumanDate(stringField(row, 'feedbackModifiedAt')),
          provenance: 'extracted',
          nodeId: feedbackId,
        },
        {
          label: 'File saved earlier',
          detail: deckTitle,
          sourceFile: stringField(row, 'deckSource') || deckTitle,
          timestamp: formatHumanDate(stringField(row, 'deckModifiedAt')),
          provenance: 'explicit',
          nodeId: deckId,
        },
      ],
      resolutionAction: {
        type: 'mark_deck_updated',
        label: `Mark ${deckTitle} Updated`,
        targetNodeId: deckId,
      },
    });
  }

  // 2. Watched-Person Emails automatically routed via (Email)-[:AUTHORED_BY]->(Person)-[:WORKS_ON]->(Project)
  const seenEmailProject = new Set<string>();
  for (const row of projectEmailRows) {
    const emailId = stringField(row, 'emailId');
    const projectId = stringField(row, 'projectId');
    const key = `${emailId}::${projectId}`;
    if (seenEmailProject.has(key)) continue;
    seenEmailProject.add(key);

    const emailTitle = stringField(row, 'emailTitle');
    const personId = stringField(row, 'personId');
    const personTitle = stringField(row, 'personTitle');
    const projectTitle = stringField(row, 'projectTitle');
    const eventId = optionalStringField(row, 'eventId');
    const eventTitle = optionalStringField(row, 'eventTitle');
    const emailModified = formatHumanDate(stringField(row, 'emailModifiedAt'));

    const relatedNodes = [emailId, personId, projectId, ...(eventId ? [eventId] : [])];
    const relatedEdges = [
      stringField(row, 'authId'),
      stringField(row, 'worksId'),
      ...(optionalStringField(row, 'attId') ? [stringField(row, 'attId')] : []),
    ].filter(Boolean);

    const steps: PathTraceStep[] = [
      { nodeId: emailId, nodeLabel: 'Document', nodeTitle: emailTitle, viaRelationship: 'AUTHORED_BY' },
      { nodeId: personId, nodeLabel: 'Person', nodeTitle: personTitle, viaRelationship: 'WORKS_ON' },
      { nodeId: projectId, nodeLabel: 'Project', nodeTitle: projectTitle },
    ];
    if (eventId && eventTitle) {
      steps.push({ nodeId: eventId, nodeLabel: 'Event', nodeTitle: eventTitle });
    }

    const evidence: EvidenceItem[] = [
      {
        label: `Routed via ${personTitle} → ${projectTitle}`,
        detail: `${emailTitle} matched watched person ${personTitle}`,
        sourceFile: stringField(row, 'emailSource') || 'Captured Email',
        timestamp: emailModified || undefined,
        provenance: 'extracted',
        nodeId: emailId,
      },
      {
        label: 'Project person rule',
        detail: `${personTitle} works on ${projectTitle}`,
        sourceFile: 'Projects & People',
        provenance: 'explicit',
        nodeId: projectId,
      },
    ];
    if (eventId && eventTitle) {
      evidence.push({
        label: 'Attendee on upcoming meeting',
        detail: `${personTitle} attends ${eventTitle}`,
        sourceFile: 'Mac Calendar',
        timestamp: formatHumanDate(stringField(row, 'eventStartsAt')) || undefined,
        provenance: 'extracted',
        nodeId: eventId,
      });
    }

    nudges.push({
      id: `personal_project_email_${emailId}_${projectId}`,
      scenarioId: 'presentation_prep',
      priority: eventId ? 'High' : 'Medium',
      title: `${projectTitle}: new message from ${personTitle}`,
      suggestion: eventTitle
        ? `"${emailTitle}" was auto-linked to ${projectTitle} via ${personTitle}, who also attends ${eventTitle}.`
        : `"${emailTitle}" was automatically associated with ${projectTitle} via watched person ${personTitle}.`,
      detectedAt: nowLabel,
      primaryNodeId: emailId,
      meetingId: eventId,
      meetingTitle: eventTitle,
      relatedNodeIds: relatedNodes,
      relatedEdgeIds: relatedEdges,
      pathTraceSummary: eventTitle
        ? `Email: ${emailTitle} -> AUTHORED_BY -> ${personTitle} -> WORKS_ON -> Project: ${projectTitle} (and ATTENDS ${eventTitle})`
        : `Email: ${emailTitle} -> AUTHORED_BY -> ${personTitle} -> WORKS_ON -> Project: ${projectTitle}`,
      pathTraceSteps: steps,
      cypherPattern: personalProjectEmailPattern,
      suggestedQuestion: `Summarize what ${personTitle} sent about ${projectTitle}.`,
      evidence,
      resolutionAction: {
        type: 'acknowledge',
        label: 'Mark Reviewed',
        targetNodeId: emailId,
      },
    });
  }

  // 3. Open Tasks linked to upcoming meetings or projects
  const tasksGrouped = new Map<string, QueryRow[]>();
  for (const row of taskRows) {
    const taskId = stringField(row, 'taskId');
    const list = tasksGrouped.get(taskId) ?? [];
    list.push(row);
    tasksGrouped.set(taskId, list);
  }
  for (const [taskId, rows] of tasksGrouped.entries()) {
    const first = rows[0];
    const taskTitle = stringField(first, 'taskTitle');
    const eventRow = rows.find((r) => Array.isArray(r.targetLabels) && r.targetLabels.includes('Event'));
    const projectRow = rows.find((r) => Array.isArray(r.targetLabels) && r.targetLabels.includes('Project'));
    const anchorRow = eventRow ?? projectRow ?? first;
    const targetId = optionalStringField(anchorRow, 'targetId');
    const targetTitle = optionalStringField(anchorRow, 'targetTitle');
    const meetingId = eventRow ? optionalStringField(eventRow, 'targetId') : undefined;
    const meetingTitle = eventRow ? optionalStringField(eventRow, 'targetTitle') : undefined;

    const relatedNodes = new Set<string>([taskId]);
    const relatedEdges = new Set<string>();
    for (const r of rows) {
      const tid = optionalStringField(r, 'targetId');
      const rid = optionalStringField(r, 'relId');
      if (tid) relatedNodes.add(tid);
      if (rid) relatedEdges.add(rid);
    }

    nudges.push({
      id: `personal_task_${taskId}`,
      scenarioId: 'presentation_prep',
      priority: meetingId ? 'High' : 'Medium',
      title: targetTitle ? `${taskTitle} (for ${targetTitle})` : taskTitle,
      suggestion: meetingTitle
        ? `Open task linked to upcoming meeting ${meetingTitle}.`
        : targetTitle
          ? `Open task connected to ${targetTitle}.`
          : 'Open task captured in your local week.',
      detectedAt: nowLabel,
      primaryNodeId: taskId,
      meetingId,
      meetingTitle,
      relatedNodeIds: [...relatedNodes],
      relatedEdgeIds: [...relatedEdges],
      pathTraceSummary: targetTitle
        ? `Task: ${taskTitle} -> ${stringField(anchorRow, 'relType') || 'BLOCKS'} -> ${targetTitle}`
        : `Task: ${taskTitle}`,
      pathTraceSteps: [
        {
          nodeId: taskId,
          nodeLabel: 'Task',
          nodeTitle: taskTitle,
          viaRelationship: targetTitle ? ((stringField(anchorRow, 'relType') as RelationshipType) || 'BLOCKS') : undefined,
        },
        ...(targetId && targetTitle
          ? [
              {
                nodeId: targetId,
                nodeLabel: (eventRow ? 'Event' : projectRow ? 'Project' : 'Document') as NodeLabel,
                nodeTitle: targetTitle,
              },
            ]
          : []),
      ],
      cypherPattern: personalOpenTaskPattern,
      suggestedQuestion: `What is connected to "${taskTitle}"?`,
      evidence: [
        {
          label: 'Open personal task',
          detail: taskTitle,
          sourceFile: stringField(first, 'taskSource') || 'Quick Capture',
          timestamp: formatHumanDate(stringField(first, 'taskModifiedAt')) || undefined,
          provenance: 'explicit',
          nodeId: taskId,
        },
      ],
      resolutionAction: {
        type: 'mark_task_done',
        label: 'Mark Done',
        targetNodeId: taskId,
      },
    });
  }

  return nudges;
}

export async function getPersonalState(): Promise<PersonalStateResponse> {
  const [graph, nudges] = await Promise.all([getPersonalGraph(), getPersonalNudges()]);
  const projects = await getPersonalProjects(graph);
  return {
    graph,
    nudges,
    projects,
    dbPath: './data/personal.rl',
  };
}

async function upsertPersonalNode(node: GraphNode): Promise<void> {
  const row: Record<string, unknown> = {
    ...node.properties,
    id: node.id,
    label: node.label,
    scenarioId: PERSONAL_SCENARIO,
    title: node.title,
    subtitle: node.subtitle,
    x: node.x,
    y: node.y,
    propertiesJson: JSON.stringify(node.properties),
  };
  await runPersonalQuery(
    `MERGE (n:${node.label} {id: $id, scenarioId: $scenarioId}) SET n += $row RETURN n.id AS id`,
    { id: node.id, scenarioId: PERSONAL_SCENARIO, row },
    { readOnly: false }
  );
}

async function upsertPersonalEdge(rel: GraphRelationship): Promise<void> {
  const row: Record<string, unknown> = {
    ...rel.properties,
    id: rel.id,
    source: rel.source,
    target: rel.target,
    type: rel.type,
    scenarioId: PERSONAL_SCENARIO,
    propertiesJson: JSON.stringify(rel.properties),
  };
  await runPersonalQuery(
    `MATCH (s {id: $source, scenarioId: $scenarioId})
     MATCH (t {id: $target, scenarioId: $scenarioId})
     MERGE (s)-[r:${rel.type} {id: $id}]->(t)
     SET r += $row
     RETURN r.id AS id`,
    {
      id: rel.id,
      source: rel.source,
      target: rel.target,
      scenarioId: PERSONAL_SCENARIO,
      row,
    },
    { readOnly: false }
  );
}

export async function createPersonalProject(
  title: string,
  description = ''
): Promise<PersonalStateResponse> {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new PersonalInputError('Project name is required.');
  await ensurePersonalStoreReady();

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const id = stableId('p_proj', cleanTitle.toLowerCase());
    const pos = pickCoordinates(graph.nodes);
    const nowIso = new Date().toISOString();
    const node: GraphNode = {
      id,
      label: 'Project',
      title: cleanTitle,
      subtitle: description.trim() || 'Personal Project',
      x: pos.x,
      y: pos.y,
      properties: {
        description: description.trim() || 'Personal Project',
        content: [cleanTitle, description.trim()].filter(Boolean).join(' — '),
        modifiedAt: nowIso,
        sourceFile: 'Projects & People',
        provenance: 'explicit',
      },
    };
    await upsertPersonalNode(node);
    return getPersonalState();
  });
}

export async function addWatchedPersonToProject(input: {
  name: string;
  email?: string;
  projectId: string;
}): Promise<PersonalStateResponse> {
  const cleanName = input.name.trim();
  const cleanEmail = input.email?.trim().toLowerCase() || '';
  if (!cleanName && !cleanEmail) {
    throw new PersonalInputError('Person name or email is required.');
  }
  if (!input.projectId?.trim()) {
    throw new PersonalInputError('Please select a project.');
  }
  await ensurePersonalStoreReady();

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const project = graph.nodes.find((n) => n.id === input.projectId && n.label === 'Project');
    if (!project) throw new PersonalInputError('Project not found.');

    const displayName =
      cleanName ||
      cleanEmail
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());

    const existingPerson = graph.nodes.find((n) => {
      if (n.label !== 'Person') return false;
      const existingEmail = typeof n.properties.email === 'string' ? n.properties.email.toLowerCase() : '';
      if (cleanEmail && existingEmail && existingEmail === cleanEmail) return true;
      return n.title.toLowerCase() === displayName.toLowerCase();
    });

    const personId = existingPerson?.id ?? stableId('p_person', (cleanEmail || displayName).toLowerCase());
    const pos = existingPerson
      ? { x: existingPerson.x, y: existingPerson.y }
      : pickCoordinates(graph.nodes, project);
    const nowIso = new Date().toISOString();
    const mergedProps: GraphNode['properties'] = {
      ...(existingPerson?.properties ?? {}),
      ...(cleanEmail ? { email: cleanEmail } : {}),
      watched: true,
      modifiedAt: nowIso,
      sourceFile: 'Projects & People',
      provenance: 'explicit',
    };

    const personNode: GraphNode = {
      id: personId,
      label: 'Person',
      title: existingPerson?.title ?? displayName,
      subtitle: cleanEmail || existingPerson?.subtitle || 'Watched stakeholder',
      x: pos.x,
      y: pos.y,
      properties: mergedProps,
    };

    await upsertPersonalNode(personNode);
    await upsertPersonalEdge({
      id: stableId('p_rel', `WORKS_ON:${personId}:${project.id}`),
      source: personId,
      target: project.id,
      type: 'WORKS_ON',
      properties: {
        since: nowIso,
        sourceFile: 'Projects & People',
        provenance: 'explicit',
        note: `Emails and notes from ${personNode.title} route to ${project.title}`,
      },
    });

    return getPersonalState();
  });
}

function parseEmailBlock(rawText: string, knownPeople: GraphNode[] = []): {
  isEmail: boolean;
  fromName: string;
  fromEmail: string;
  subject: string;
  date?: string;
  body: string;
} {
  const lines = rawText.split(/\r?\n/);
  const headText = lines.slice(0, 8).join('\n');
  const fromMatch = headText.match(/^From\s*:\s*(.+)$/im);
  const subjectMatch = headText.match(/^Subject\s*:\s*(.+)$/im);
  const toMatch = headText.match(/^To\s*:\s*(.+)$/im);
  const dateMatch = headText.match(/^(?:Date|Sent)\s*:\s*(.+)$/im);

  // Also detect Outlook Web / Mac copy-paste without "From:" prefix:
  // e.g. Line 1: "Mikko Korhonen <mikko@company.com>" or "Subject" + Line 2: "To: ..."
  const outlookSenderLine = lines
    .slice(0, 5)
    .find((line) => /<[^@\s]+@[^@\s]+\.[^>\s]+>/.test(line) && !/^To\s*:/i.test(line));
  const topEmailAddr = headText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/)?.[1]?.toLowerCase() ?? '';
  const watchedSender = knownPeople.find((p) => {
    const pe = typeof p.properties.email === 'string' ? p.properties.email.toLowerCase() : '';
    return (pe && topEmailAddr === pe) || (Boolean(toMatch) && lines.slice(0, 4).some((l) => l.toLowerCase().includes(p.title.toLowerCase())));
  });

  if (!fromMatch && !subjectMatch && !outlookSenderLine && !(toMatch && (topEmailAddr || watchedSender))) {
    return { isEmail: false, fromName: '', fromEmail: '', subject: '', body: rawText };
  }

  const rawFrom = fromMatch?.[1]?.trim() ?? outlookSenderLine?.trim() ?? '';
  const emailAddrMatch = rawFrom.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const fromEmail =
    emailAddrMatch?.[1]?.toLowerCase() ||
    (typeof watchedSender?.properties.email === 'string' ? watchedSender.properties.email.toLowerCase() : '') ||
    topEmailAddr;

  let fromName = rawFrom
    .replace(/<[^>]+>/g, '')
    .replace(fromEmail, '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .trim();
  if (!fromName && watchedSender) {
    fromName = watchedSender.title;
  }
  if (!fromName && fromEmail) {
    fromName = fromEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  // Infer subject if Outlook paste put subject on line 1 above sender/To
  let subject = subjectMatch?.[1]?.trim() ?? '';
  if (!subject) {
    const firstNonHeader = lines.find(
      (line) =>
        line.trim().length > 2 &&
        !/^(?:From|To|Cc|Bcc|Date|Sent|Subject)\s*:/i.test(line) &&
        line.trim() !== outlookSenderLine?.trim()
    );
    subject = firstNonHeader
      ? firstNonHeader.trim().slice(0, 90)
      : fromName
        ? `Email from ${fromName}`
        : 'Email Message';
  }

  let parsedDate: string | undefined;
  if (dateMatch?.[1]) {
    const ts = Date.parse(dateMatch[1].trim());
    if (!Number.isNaN(ts)) parsedDate = new Date(ts).toISOString();
  }

  const body = rawText
    .replace(/^(?:From|To|Cc|Bcc|Date|Sent|Subject|Message-ID|MIME-Version|Content-Type|Content-Transfer-Encoding)\s*:.*$/gim, '')
    .trim();

  return {
    isEmail: true,
    fromName,
    fromEmail,
    subject,
    date: parsedDate,
    body: body || rawText,
  };
}

function parseIcsBasic(content: string): Array<{
  uid: string;
  title: string;
  startsAt?: string;
  location: string;
  description: string;
  attendees: Array<{ name: string; email?: string }>;
}> {
  const unfolded = content.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi) ?? [];
  const prop = (block: string, key: string) => {
    const line = block.split(/\r?\n/).find((l) => l.toUpperCase().startsWith(key + ':') || l.toUpperCase().startsWith(key + ';'));
    if (!line) return '';
    return line.slice(line.indexOf(':') + 1).replace(/\\[nN]/g, '\n').replace(/\\,/g, ',').trim();
  };
  const parseDate = (raw: string) => {
    const m = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/);
    if (!m) return undefined;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))).toISOString();
  };

  return blocks.map((block, idx) => {
    const attendees: Array<{ name: string; email?: string }> = [];
    for (const line of block.split(/\r?\n/)) {
      if (!/^ATTENDEE[;:]/i.test(line)) continue;
      const cn = line.match(/CN=(?:"([^"]+)"|([^;:]+))/i);
      const mail = line.match(/mailto:([^\s;]+)/i);
      const email = mail?.[1]?.trim().toLowerCase();
      const name = (cn?.[1] ?? cn?.[2] ?? email?.split('@')[0]?.replace(/[._-]+/g, ' ') ?? '').trim();
      if (name.length >= 2) attendees.push({ name, email });
    }
    return {
      uid: prop(block, 'UID') || `ics-${idx}`,
      title: prop(block, 'SUMMARY') || 'Calendar Event',
      startsAt: parseDate(prop(block, 'DTSTART')),
      location: prop(block, 'LOCATION'),
      description: prop(block, 'DESCRIPTION'),
      attendees,
    };
  });
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function findMatchingNodesInText(text: string, candidates: GraphNode[]): GraphNode[] {
  const lower = text.toLowerCase();
  const matches = new Map<string, GraphNode>();

  for (const node of candidates) {
    const title = node.title.toLowerCase();
    const email = typeof node.properties.email === 'string' ? node.properties.email.toLowerCase() : '';
    if (title.length >= 3 && lower.includes(title)) {
      matches.set(node.id, node);
      continue;
    }
    if (email && lower.includes(email)) {
      matches.set(node.id, node);
      continue;
    }
    // Match first name of watched Person nodes cleanly (word boundary)
    if (node.label === 'Person') {
      const firstName = title.split(/\s+/)[0];
      if (firstName && firstName.length >= 3 && new RegExp(`\\b${firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) {
        matches.set(node.id, node);
        continue;
      }
    }
    // Match weekday mentions (e.g. "before Monday") to upcoming Events on that weekday!
    if (node.label === 'Event' && typeof node.properties.startsAt === 'string') {
      const d = new Date(node.properties.startsAt);
      if (!Number.isNaN(d.getTime())) {
        const dayName = WEEKDAYS[d.getDay()];
        if (dayName && new RegExp(`\\b${dayName}\\b`, 'i').test(lower)) {
          matches.set(node.id, node);
        }
      }
    }
  }

  return [...matches.values()];
}

function isTaskLikeText(text: string): boolean {
  const trimmed = text.trim();
  return /^(?:[-*]\s*\[ ?\]\s*|todo\s*:|task\s*:|action\s*:|need to\b|have to\b|must\b|remember to\b|finish\b|prepare\b|send\b|update\b|book\b|review\b|fix\b)/i.test(
    trimmed
  );
}

export async function capturePersonalItem(
  input: PersonalCaptureInput
): Promise<PersonalCaptureResult> {
  const rawText = input.text?.trim() ?? '';
  const file = input.file;
  if (!rawText && !file) {
    throw new PersonalInputError('Type a thought, paste an email, or attach a file.');
  }
  await ensurePersonalStoreReady();

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const placed = [...graph.nodes];
    const createdNodes: GraphNode[] = [];
    const linkedTargets: string[] = [];
    const nowIso = new Date().toISOString();

    const ensurePerson = async (
      name: string,
      email: string | undefined,
      sourceFile: string
    ): Promise<GraphNode> => {
      const cleanEmail = email?.trim().toLowerCase();
      const cleanName = name.trim() || (cleanEmail ? cleanEmail.split('@')[0] : 'Unknown');
      const existing = placed.find((n) => {
        if (n.label !== 'Person') return false;
        const nEmail = typeof n.properties.email === 'string' ? n.properties.email.toLowerCase() : '';
        if (cleanEmail && nEmail && nEmail === cleanEmail) return true;
        return n.title.toLowerCase() === cleanName.toLowerCase();
      });
      if (existing) return existing;

      const pos = pickCoordinates(placed);
      const personNode: GraphNode = {
        id: stableId('p_person', (cleanEmail || cleanName).toLowerCase()),
        label: 'Person',
        title: cleanName,
        subtitle: cleanEmail || `From ${sourceFile}`,
        x: pos.x,
        y: pos.y,
        properties: {
          ...(cleanEmail ? { email: cleanEmail } : {}),
          modifiedAt: nowIso,
          sourceFile,
          provenance: 'extracted',
        },
      };
      await upsertPersonalNode(personNode);
      placed.push(personNode);
      createdNodes.push(personNode);
      return personNode;
    };

    // Case 1: Dropped .ics calendar file
    if (file && extname(file.name).toLowerCase() === '.ics' && file.textContent) {
      const events = parseIcsBasic(file.textContent);
      for (const evt of events) {
        const eventId = stableId('p_evt', `${file.name}:${evt.uid}`);
        const pos = pickCoordinates(placed);
        const eventNode: GraphNode = {
          id: eventId,
          label: 'Event',
          title: evt.title,
          subtitle: evt.startsAt
            ? formatHumanDate(evt.startsAt) + (evt.location ? ` · ${evt.location}` : '')
            : file.name,
          x: pos.x,
          y: pos.y,
          properties: {
            ...(evt.startsAt ? { startsAt: evt.startsAt, startsIn: formatStartsIn(evt.startsAt) } : {}),
            location: evt.location,
            description: evt.description,
            content: [evt.title, evt.description, evt.location].filter(Boolean).join(' '),
            sourceFile: file.name,
            modifiedAt: file.lastModified || nowIso,
            provenance: 'extracted',
          },
        };
        await upsertPersonalNode(eventNode);
        placed.push(eventNode);
        createdNodes.push(eventNode);

        for (const att of evt.attendees) {
          const person = await ensurePerson(att.name, att.email, file.name);
          await upsertPersonalEdge({
            id: stableId('p_rel', `ATTENDS:${person.id}:${eventId}`),
            source: person.id,
            target: eventId,
            type: 'ATTENDS',
            properties: { since: nowIso, sourceFile: file.name, provenance: 'extracted' },
          });
        }
      }
      const state = await getPersonalState();
      return {
        ...state,
        summary: `Imported ${events.length} calendar event${events.length === 1 ? '' : 's'} from ${file.name}.`,
        createdNodes,
        linkedTargets,
      };
    }

    // Combined text from email/note/file
    const textForAnalysis = [rawText, file?.textContent ?? ''].filter(Boolean).join('\n\n').trim();
    const isEml = Boolean(file && extname(file.name).toLowerCase() === '.eml');
    const knownPeople = placed.filter((n) => n.label === 'Person');
    const parsedEmail = parseEmailBlock(textForAnalysis, knownPeople);

    // Case 2: Email (.eml or pasted email with From:/Subject:)
    if (isEml || parsedEmail.isEmail) {
      const emailDate = parsedEmail.date || file?.lastModified || nowIso;
      const sourceFile = file?.name || 'Pasted Outlook Email';
      const title = parsedEmail.subject || file?.name || 'Email Message';
      const emailId = 'p_email_' + randomUUID().replace(/-/g, '').slice(0, 12);
      const pos = pickCoordinates(placed);
      const emailNode: GraphNode = {
        id: emailId,
        label: 'Document',
        title,
        subtitle: parsedEmail.fromName ? `Email from ${parsedEmail.fromName}` : sourceFile,
        x: pos.x,
        y: pos.y,
        properties: {
          kind: 'email',
          from: parsedEmail.fromName || parsedEmail.fromEmail,
          fromEmail: parsedEmail.fromEmail,
          content: parsedEmail.body.slice(0, 4000),
          modifiedAt: emailDate,
          lastModified: formatHumanDate(emailDate),
          sourceFile,
          provenance: 'extracted',
        },
      };
      await upsertPersonalNode(emailNode);
      placed.push(emailNode);
      createdNodes.push(emailNode);

      if (parsedEmail.fromName || parsedEmail.fromEmail) {
        const sender = await ensurePerson(parsedEmail.fromName, parsedEmail.fromEmail, sourceFile);
        await upsertPersonalEdge({
          id: stableId('p_rel', `AUTHORED_BY:${emailId}:${sender.id}`),
          source: emailId,
          target: sender.id,
          type: 'AUTHORED_BY',
          properties: { since: emailDate, sourceFile, provenance: 'extracted' },
        });
        linkedTargets.push(sender.title);

        // Check if this sender WORKS_ON any Project in Relate!
        const workedProjects = graph.relationships
          .filter((r) => r.type === 'WORKS_ON' && r.source === sender.id)
          .map((r) => graph.nodes.find((n) => n.id === r.target))
          .filter((n): n is GraphNode => Boolean(n));
        for (const proj of workedProjects) {
          linkedTargets.push(`Project: ${proj.title}`);
        }
      }

      // Link to explicitly selected project/event or text-matched nodes
      const matched = findMatchingNodesInText(title + '\n' + parsedEmail.body, placed.filter((n) => n.id !== emailId));
      const explicitTargets = [input.projectId, input.eventId]
        .filter((id): id is string => Boolean(id))
        .map((id) => placed.find((n) => n.id === id))
        .filter((n): n is GraphNode => Boolean(n));

      for (const target of [...explicitTargets, ...matched]) {
        if (target.id === emailId || target.label === 'Person') continue;
        const relType: RelationshipType =
          target.label === 'Event'
            ? 'PREPARES_FOR'
            : target.label === 'Document'
              ? 'NEEDS_REVIEW'
              : 'MENTIONS';
        await upsertPersonalEdge({
          id: stableId('p_rel', `${relType}:${emailId}:${target.id}`),
          source: emailId,
          target: target.id,
          type: relType,
          properties: { since: emailDate, sourceFile, provenance: explicitTargets.includes(target) ? 'explicit' : 'inferred' },
        });
        linkedTargets.push(target.title);
      }

      const state = await getPersonalState();
      const uniqueLinks = [...new Set(linkedTargets)];
      return {
        ...state,
        summary: uniqueLinks.length
          ? `Saved email "${title}" and linked to ${uniqueLinks.join(', ')}.`
          : `Saved email "${title}" to your local graph.`,
        createdNodes,
        linkedTargets: uniqueLinks,
      };
    }

    // Case 3: Dropped/Attached File (non-.ics, non-.eml)
    if (file) {
      const fileMod = file.lastModified || nowIso;
      const existingFile = placed.find(
        (n) => n.label === 'Document' && n.title.toLowerCase() === file.name.toLowerCase()
      );
      const docId = existingFile?.id ?? stableId('p_file', file.name.toLowerCase());
      const pos = existingFile
        ? { x: existingFile.x, y: existingFile.y }
        : pickCoordinates(placed);
      const content = [rawText, file.textContent ?? ''].filter(Boolean).join('\n\n').slice(0, 6000);
      const docNode: GraphNode = {
        id: docId,
        label: 'Document',
        title: file.name,
        subtitle: `File · ${formatHumanDate(fileMod)}`,
        x: pos.x,
        y: pos.y,
        properties: {
          ...(existingFile?.properties ?? {}),
          kind: 'file',
          path: file.name,
          sourceFile: file.name,
          mimeType: file.mimeType || 'application/octet-stream',
          size: file.size ?? 0,
          modifiedAt: fileMod,
          lastModified: formatHumanDate(fileMod),
          content: content || `Attached local file ${file.name}`,
          provenance: 'explicit',
        },
      };
      await upsertPersonalNode(docNode);
      if (!existingFile) {
        placed.push(docNode);
        createdNodes.push(docNode);
      }

      const matched = findMatchingNodesInText(
        file.name + ' ' + content,
        placed.filter((n) => n.id !== docId)
      );
      const explicitTargets = [input.projectId, input.eventId]
        .filter((id): id is string => Boolean(id))
        .map((id) => placed.find((n) => n.id === id))
        .filter((n): n is GraphNode => Boolean(n));

      for (const target of [...explicitTargets, ...matched]) {
        if (target.id === docId) continue;
        const relType: RelationshipType =
          target.label === 'Event' ? 'PREPARES_FOR' : 'MENTIONS';
        await upsertPersonalEdge({
          id: stableId('p_rel', `${relType}:${docId}:${target.id}`),
          source: docId,
          target: target.id,
          type: relType,
          properties: {
            since: fileMod,
            sourceFile: file.name,
            provenance: explicitTargets.includes(target) ? 'explicit' : 'inferred',
          },
        });
        linkedTargets.push(target.title);
      }

      const state = await getPersonalState();
      const uniqueLinks = [...new Set(linkedTargets)];
      return {
        ...state,
        summary: uniqueLinks.length
          ? `${existingFile ? 'Updated' : 'Added'} file "${file.name}" and linked to ${uniqueLinks.join(', ')}.`
          : `${existingFile ? 'Updated' : 'Added'} file "${file.name}" to your local graph.`,
        createdNodes,
        linkedTargets: uniqueLinks,
      };
    }

    // Case 4: Plain text Thought / Note / Idea / Task
    const isTask = isTaskLikeText(rawText);
    const firstLine = rawText.split(/\r?\n/)[0].replace(/^[-*#\s]+/, '').replace(/^(?:todo|task|action)\s*:\s*/i, '').trim();
    const title = firstLine.length > 90 ? firstLine.slice(0, 89) + '…' : firstLine;
    const isIdea = /^idea\s*:/i.test(rawText);
    const id = (isTask ? 'p_task_' : 'p_note_') + randomUUID().replace(/-/g, '').slice(0, 12);
    const pos = pickCoordinates(placed);

    const node: GraphNode = {
      id,
      label: isTask ? 'Task' : 'Document',
      title,
      subtitle: isTask ? 'Personal task' : isIdea ? 'Idea' : 'Quick note',
      x: pos.x,
      y: pos.y,
      properties: {
        kind: isTask ? 'task' : isIdea ? 'idea' : 'note',
        content: rawText,
        status: isTask ? 'Open' : 'Captured',
        priority: isTask ? 'High' : 'Medium',
        modifiedAt: nowIso,
        lastModified: formatHumanDate(nowIso),
        sourceFile: 'Quick Capture',
        provenance: 'explicit',
      },
    };
    await upsertPersonalNode(node);
    placed.push(node);
    createdNodes.push(node);

    const matched = findMatchingNodesInText(rawText, placed.filter((n) => n.id !== id));
    const explicitTargets = [input.projectId, input.eventId]
      .filter((idVal): idVal is string => Boolean(idVal))
      .map((idVal) => placed.find((n) => n.id === idVal))
      .filter((n): n is GraphNode => Boolean(n));

    for (const target of [...explicitTargets, ...matched]) {
      if (target.id === id) continue;
      const relType: RelationshipType = isTask
        ? target.label === 'Event' || target.label === 'Project'
          ? 'BLOCKS'
          : 'MENTIONS'
        : target.label === 'Event'
          ? 'PREPARES_FOR'
          : target.label === 'Document'
            ? 'NEEDS_REVIEW'
            : 'MENTIONS';
      await upsertPersonalEdge({
        id: stableId('p_rel', `${relType}:${id}:${target.id}`),
        source: id,
        target: target.id,
        type: relType,
        properties: {
          since: nowIso,
          sourceFile: 'Quick Capture',
          provenance: explicitTargets.includes(target) ? 'explicit' : 'inferred',
        },
      });
      linkedTargets.push(target.title);
    }

    const state = await getPersonalState();
    const uniqueLinks = [...new Set(linkedTargets)];
    return {
      ...state,
      summary: uniqueLinks.length
        ? `Saved ${isTask ? 'task' : isIdea ? 'idea' : 'note'} and linked to ${uniqueLinks.join(', ')}.`
        : `Saved ${isTask ? 'task' : isIdea ? 'idea' : 'note'} to your local week.`,
      createdNodes,
      linkedTargets: uniqueLinks,
    };
  });
}

export async function syncMacCalendar(): Promise<PersonalSyncResult> {
  if (process.platform !== 'darwin') {
    throw new PersonalInputError(
      'Direct Mac Calendar sync requires macOS. Drag an .ics file into the capture box instead.'
    );
  }
  await ensurePersonalStoreReady();

  // Read next 14 days of events directly from Apple Calendar via JXA (local, read-only)
  const jxa = `
    const Calendar = Application('Calendar');
    const now = new Date();
    const start = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const end = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const out = [];
    const cals = Calendar.calendars();
    for (let i = 0; i < cals.length; i++) {
      const cal = cals[i];
      let calName = 'Calendar';
      try { calName = String(cal.name()); } catch (e) {}
      let evts = [];
      try {
        evts = cal.events.whose({ _and: [{ startDate: { _greaterThanEquals: start } }, { startDate: { _lessThanEquals: end } }] })();
      } catch (e) { continue; }
      for (let j = 0; j < evts.length; j++) {
        const ev = evts[j];
        try {
          const summary = String(ev.summary() || 'Untitled Event');
          const sDate = ev.startDate();
          const loc = ev.location ? String(ev.location() || '') : '';
          const desc = ev.description ? String(ev.description() || '') : '';
          const uid = ev.uid ? String(ev.uid() || (calName + '-' + summary + '-' + sDate.toISOString())) : (calName + '-' + summary);
          const attendees = [];
          try {
            const atts = ev.attendees();
            for (let k = 0; k < atts.length; k++) {
              const a = atts[k];
              const name = a.displayName ? String(a.displayName() || '') : '';
              const email = a.email ? String(a.email() || '') : '';
              if (name || email) attendees.push({ name, email });
            }
          } catch (e) {}
          out.push({
            uid,
            title: summary,
            startsAt: sDate.toISOString(),
            location: loc,
            description: desc.slice(0, 600),
            calendar: calName,
            attendees,
          });
        } catch (e) {}
      }
    }
    JSON.stringify(out.slice(0, 40));
  `;

  let parsed: Array<{
    uid: string;
    title: string;
    startsAt: string;
    location: string;
    description: string;
    calendar: string;
    attendees: Array<{ name: string; email: string }>;
  }> = [];

  try {
    const stdout = await runOsaScript(jxa, 'JavaScript');
    parsed = stdout ? (JSON.parse(stdout) as typeof parsed) : [];
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new PersonalInputError(
      'Could not read Apple Calendar (' + msg + '). Grant Calendar automation access or drag an .ics file into the capture box.'
    );
  }

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const placed = [...graph.nodes];
    const nowIso = new Date().toISOString();

    for (const evt of parsed) {
      const eventId = stableId('p_evt', evt.uid);
      const existing = placed.find((n) => n.id === eventId);
      const pos = existing ? { x: existing.x, y: existing.y } : pickCoordinates(placed);
      const eventNode: GraphNode = {
        id: eventId,
        label: 'Event',
        title: evt.title,
        subtitle: formatHumanDate(evt.startsAt) + (evt.location ? ` · ${evt.location}` : ''),
        x: pos.x,
        y: pos.y,
        properties: {
          ...(existing?.properties ?? {}),
          startsAt: evt.startsAt,
          startsIn: formatStartsIn(evt.startsAt),
          location: evt.location,
          description: evt.description,
          calendar: evt.calendar,
          content: [evt.title, evt.description, evt.location].filter(Boolean).join(' '),
          sourceFile: `Mac Calendar (${evt.calendar})`,
          modifiedAt: nowIso,
          provenance: 'extracted',
        },
      };
      await upsertPersonalNode(eventNode);
      if (!existing) placed.push(eventNode);

      for (const att of evt.attendees) {
        const cleanEmail = att.email?.trim().toLowerCase() || '';
        const cleanName =
          att.name?.trim() ||
          (cleanEmail ? cleanEmail.split('@')[0].replace(/[._-]+/g, ' ') : '');
        if (!cleanName && !cleanEmail) continue;

        const existingPerson = placed.find((n) => {
          if (n.label !== 'Person') return false;
          const nEmail = typeof n.properties.email === 'string' ? n.properties.email.toLowerCase() : '';
          if (cleanEmail && nEmail && nEmail === cleanEmail) return true;
          return n.title.toLowerCase() === cleanName.toLowerCase();
        });
        const personId = existingPerson?.id ?? stableId('p_person', (cleanEmail || cleanName).toLowerCase());
        if (!existingPerson) {
          const pPos = pickCoordinates(placed, eventNode);
          const pNode: GraphNode = {
            id: personId,
            label: 'Person',
            title: cleanName,
            subtitle: cleanEmail || 'Calendar attendee',
            x: pPos.x,
            y: pPos.y,
            properties: {
              ...(cleanEmail ? { email: cleanEmail } : {}),
              sourceFile: `Mac Calendar (${evt.calendar})`,
              modifiedAt: nowIso,
              provenance: 'extracted',
            },
          };
          await upsertPersonalNode(pNode);
          placed.push(pNode);
        }
        await upsertPersonalEdge({
          id: stableId('p_rel', `ATTENDS:${personId}:${eventId}`),
          source: personId,
          target: eventId,
          type: 'ATTENDS',
          properties: {
            since: nowIso,
            sourceFile: `Mac Calendar (${evt.calendar})`,
            provenance: 'extracted',
          },
        });
      }
    }

    const state = await getPersonalState();
    return {
      ...state,
      importedCount: parsed.length,
      summary:
        parsed.length > 0
          ? `Synced ${parsed.length} upcoming event${parsed.length === 1 ? '' : 's'} from Mac Calendar.`
          : 'Connected to Mac Calendar — no events found in the next 14 days.',
    };
  });
}

export async function syncAppleMailForWatchedPeople(): Promise<PersonalSyncResult> {
  if (process.platform !== 'darwin') {
    throw new PersonalInputError(
      'Direct Apple Mail sync requires macOS. Paste Outlook emails or drop .eml files into the capture box.'
    );
  }
  await ensurePersonalStoreReady();

  const currentGraph = await getPersonalGraph();
  const watchedPersonIds = new Set(
    currentGraph.relationships
      .filter((r) => r.type === 'WORKS_ON')
      .map((r) => r.source)
  );
  const watchedPeople = currentGraph.nodes.filter(
    (n) => n.label === 'Person' && watchedPersonIds.has(n.id)
  );

  if (watchedPeople.length === 0) {
    throw new PersonalInputError(
      'Add at least one person to a project first so Ambient knows whose emails to watch.'
    );
  }

  const needles = watchedPeople
    .flatMap((p) => [
      typeof p.properties.email === 'string' ? p.properties.email.toLowerCase() : '',
      p.title.toLowerCase(),
    ])
    .filter((s) => s.length >= 3);

  const jxa = `
    const Mail = Application('Mail');
    const needles = ${JSON.stringify(needles)};
    const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const out = [];
    const msgs = Mail.inbox.messages();
    const limit = Math.min(msgs.length, 150);
    for (let i = 0; i < limit && out.length < 25; i++) {
      try {
        const m = msgs[i];
        const dt = m.dateReceived();
        if (dt < cutoff) continue;
        const sender = String(m.sender() || '');
        const lowerSender = sender.toLowerCase();
        if (!needles.some((n) => lowerSender.includes(n))) continue;
        const subject = String(m.subject() || 'Email');
        const content = String(m.content() || '').slice(0, 2000);
        const mid = String(m.messageId ? m.messageId() : (sender + ':' + subject + ':' + dt.toISOString()));
        out.push({ id: mid, sender, subject, date: dt.toISOString(), content });
      } catch (e) {}
    }
    JSON.stringify(out);
  `;

  let messages: Array<{ id: string; sender: string; subject: string; date: string; content: string }> = [];
  try {
    const stdout = await runOsaScript(jxa, 'JavaScript');
    messages = stdout ? (JSON.parse(stdout) as typeof messages) : [];
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new PersonalInputError(
      'Apple Mail sync unavailable (' + msg + '). If you use Outlook directly, just paste emails or drop .eml files into the capture box.'
    );
  }

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const placed = [...graph.nodes];

    for (const msg of messages) {
      const emailId = stableId('p_mail', msg.id);
      const existing = placed.find((n) => n.id === emailId);
      const pos = existing ? { x: existing.x, y: existing.y } : pickCoordinates(placed);
      const lowerSender = msg.sender.toLowerCase();
      const matchedPerson = watchedPeople.find((p) => {
        const em = typeof p.properties.email === 'string' ? p.properties.email.toLowerCase() : '';
        return (em && lowerSender.includes(em)) || lowerSender.includes(p.title.toLowerCase());
      });

      const emailNode: GraphNode = {
        id: emailId,
        label: 'Document',
        title: msg.subject,
        subtitle: `Email from ${matchedPerson?.title ?? msg.sender}`,
        x: pos.x,
        y: pos.y,
        properties: {
          kind: 'email',
          from: msg.sender,
          content: msg.content,
          modifiedAt: msg.date,
          lastModified: formatHumanDate(msg.date),
          sourceFile: 'Apple Mail (Watched)',
          provenance: 'extracted',
        },
      };
      await upsertPersonalNode(emailNode);
      if (!existing) placed.push(emailNode);

      if (matchedPerson) {
        await upsertPersonalEdge({
          id: stableId('p_rel', `AUTHORED_BY:${emailId}:${matchedPerson.id}`),
          source: emailId,
          target: matchedPerson.id,
          type: 'AUTHORED_BY',
          properties: {
            since: msg.date,
            sourceFile: 'Apple Mail (Watched)',
            provenance: 'extracted',
          },
        });
      }
    }

    const state = await getPersonalState();
    return {
      ...state,
      importedCount: messages.length,
      summary:
        messages.length > 0
          ? `Synced ${messages.length} email${messages.length === 1 ? '' : 's'} from your watched project people.`
          : 'No recent emails found in Apple Mail from your watched people (last 14 days).',
    };
  });
}

export async function resolvePersonalRisk(
  input: Omit<AmbientResolveInput, 'scenarioId'>
): Promise<AmbientMutationResult> {
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const target = graph.nodes.find((n) => n.id === input.targetNodeId);
    if (!target) throw new PersonalInputError('Item not found in personal graph.');

    const nowIso = new Date().toISOString();
    const updatedProps: GraphNode['properties'] = { ...target.properties };
    if (input.actionType === 'mark_deck_updated') {
      updatedProps.modifiedAt = nowIso;
      updatedProps.lastModified = formatHumanDate(nowIso);
      updatedProps.status = 'Updated';
    } else if (input.actionType === 'mark_task_done') {
      updatedProps.status = 'Done';
      updatedProps.resolved = true;
      updatedProps.resolvedAt = nowIso;
    } else {
      updatedProps.resolved = true;
      updatedProps.resolvedAt = nowIso;
      updatedProps.status = 'Reviewed';
    }

    await runPersonalQuery(
      'MATCH (n {id: $id, scenarioId: $scenarioId}) SET n += $patch RETURN n.id AS id',
      {
        id: target.id,
        scenarioId: PERSONAL_SCENARIO,
        patch: { ...updatedProps, propertiesJson: JSON.stringify(updatedProps) },
      },
      { readOnly: false }
    );

    const [updatedGraph, nudges] = await Promise.all([getPersonalGraph(), getPersonalNudges()]);
    return { graph: updatedGraph, nudges, updatedNode: { ...target, properties: updatedProps } };
  });
}

export async function queryPersonalGraph(question: string): Promise<ContextQueryResult> {
  await ensurePersonalStoreReady();
  const terms = (question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1).slice(0, 8);
  const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const matchedStatements: Array<{ statement: string; topScore: number }> = [];
  let hits: Array<GraphNode & { score: number }> = [];

  if (terms.length > 0) {
    const searchText = terms.join(' ');
    const results = await Promise.all(
      personalIndexes.map(async (idx) => {
        const statement =
          `MATCH (n:${idx.label}) SEARCH n IN (FULLTEXT INDEX ${idx.name} FOR $searchText LIMIT 25) SCORE AS score ` +
          `WHERE n.scenarioId = $scenarioId RETURN n.id AS id, n.label AS label, n.title AS title, n.subtitle AS subtitle, n.x AS x, n.y AS y, n.propertiesJson AS propertiesJson, score ORDER BY score DESC LIMIT 25`;
        const rows = await runPersonalQuery(statement, {
          scenarioId: PERSONAL_SCENARIO,
          searchText,
        });
        const mapped = rows.map((row) => ({
          id: stringField(row, 'id'),
          label: stringField(row, 'label') as NodeLabel,
          title: stringField(row, 'title'),
          subtitle: stringField(row, 'subtitle'),
          x: numberField(row, 'x'),
          y: numberField(row, 'y'),
          properties: propertiesFromJson(row.propertiesJson),
          score: numberField(row, 'score'),
        }));
        if (mapped.length > 0) {
          matchedStatements.push({ statement, topScore: mapped[0].score });
        }
        return mapped;
      })
    );
    const dedup = new Map<string, GraphNode & { score: number }>();
    for (const hit of results.flat()) {
      const curr = dedup.get(hit.id);
      if (!curr || hit.score > curr.score) dedup.set(hit.id, hit);
    }
    hits = [...dedup.values()].sort((a, b) => b.score - a.score);
  }

  const graph = await getPersonalGraph();
  const topIds = new Set(hits.slice(0, 5).map((h) => h.id));
  const incident = graph.relationships.filter((r) => topIds.has(r.source) || topIds.has(r.target));
  const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));

  const cited = new Set<string>(topIds);
  const paths: string[] = [];
  for (const rel of incident.slice(0, 8)) {
    cited.add(rel.source);
    cited.add(rel.target);
    const s = nodesById.get(rel.source);
    const t = nodesById.get(rel.target);
    if (s && t) paths.push(`${s.title} -[${rel.type}]-> ${t.title}`);
  }

  const answerParts: string[] = [];
  if (hits.length > 0) {
    answerParts.push(
      `Found **${hits[0].label}: ${hits[0].title}**` +
        (hits.length > 1 ? ` (also matched: ${hits.slice(1, 4).map((h) => h.title).join(', ')})` : '') +
        '.'
    );
  } else {
    answerParts.push(
      `No items in your personal week matched "${question}" yet. Try syncing Mac Calendar or dropping notes/emails into the capture box.`
    );
  }
  if (paths.length > 0) {
    answerParts.push('**Connected in your graph:** ' + paths.slice(0, 5).join('; ') + '.');
  }

  const cypher = matchedStatements
    .sort((a, b) => b.topScore - a.topScore)
    .slice(0, 2)
    .map((s) => s.statement)
    .join('\n\n');

  return {
    answer: answerParts.join('\n\n'),
    source: 'local-graph',
    referencedNodeIds: [...cited].slice(0, 12),
    cypherExecuted:
      cypher ||
      'MATCH (n) WHERE n.scenarioId = "personal" RETURN n.label, n.title LIMIT 20',
    timestamp,
  };
}

export async function clearPersonalGraph(): Promise<PersonalStateResponse> {
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    await runPersonalQuery('MATCH (n) DETACH DELETE n', {}, { readOnly: false });
    return getPersonalState();
  });
}

export async function updatePersonalNode(
  nodeId: string,
  updates: { title?: string; content?: string; status?: string; location?: string; startsAt?: string }
): Promise<PersonalStateResponse> {
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const existing = graph.nodes.find((n) => n.id === nodeId);
    if (!existing) throw new PersonalInputError('Item not found.');

    const nowIso = new Date().toISOString();
    const nextTitle = updates.title !== undefined && updates.title.trim() ? updates.title.trim() : existing.title;
    const nextProps: GraphNode['properties'] = {
      ...existing.properties,
      modifiedAt: nowIso,
      lastModified: formatHumanDate(nowIso),
    };
    if (updates.content !== undefined) {
      nextProps.content = updates.content;
      if (existing.label === 'Project') {
        nextProps.description = updates.content;
      }
    }
    if (updates.status !== undefined) {
      nextProps.status = updates.status;
      nextProps.resolved = updates.status === 'Done' || updates.status === 'Reviewed';
    }
    if (updates.location !== undefined) nextProps.location = updates.location.trim();
    if (updates.startsAt !== undefined && updates.startsAt.trim()) {
      const ts = Date.parse(updates.startsAt);
      if (!Number.isNaN(ts)) {
        const iso = new Date(ts).toISOString();
        nextProps.startsAt = iso;
        nextProps.startsIn = formatStartsIn(iso);
      }
    }

    const nextSubtitle =
      existing.label === 'Event' && typeof nextProps.startsAt === 'string'
        ? formatHumanDate(nextProps.startsAt) +
          (typeof nextProps.location === 'string' && nextProps.location ? ` · ${nextProps.location}` : '')
        : existing.subtitle;

    await runPersonalQuery(
      'MATCH (n {id: $id, scenarioId: $scenarioId}) SET n += $patch RETURN n.id AS id',
      {
        id: nodeId,
        scenarioId: PERSONAL_SCENARIO,
        patch: {
          ...nextProps,
          title: nextTitle,
          subtitle: nextSubtitle,
          propertiesJson: JSON.stringify(nextProps),
        },
      },
      { readOnly: false }
    );
    return getPersonalState();
  });
}

export async function deletePersonalNode(nodeId: string): Promise<PersonalStateResponse> {
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    await runPersonalQuery(
      'MATCH (n {id: $id, scenarioId: $scenarioId}) DETACH DELETE n',
      { id: nodeId, scenarioId: PERSONAL_SCENARIO },
      { readOnly: false }
    );
    return getPersonalState();
  });
}

export async function addPersonalLink(input: {
  sourceId: string;
  targetId: string;
  relationshipType?: RelationshipType;
}): Promise<PersonalStateResponse> {
  if (!input.sourceId || !input.targetId || input.sourceId === input.targetId) {
    throw new PersonalInputError('Select two different items to link.');
  }
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const source = graph.nodes.find((n) => n.id === input.sourceId);
    const target = graph.nodes.find((n) => n.id === input.targetId);
    if (!source || !target) throw new PersonalInputError('Both items must exist.');

    const allowed: RelationshipType[] = [
      'PREPARES_FOR',
      'ATTENDS',
      'BLOCKS',
      'MENTIONS',
      'NEEDS_REVIEW',
      'AUTHORED_BY',
      'WORKS_ON',
    ];
    let relType: RelationshipType =
      input.relationshipType && allowed.includes(input.relationshipType)
        ? input.relationshipType
        : source.label === 'Task' && (target.label === 'Event' || target.label === 'Project')
          ? 'BLOCKS'
          : source.label === 'Person' && target.label === 'Project'
            ? 'WORKS_ON'
            : source.label === 'Person' && target.label === 'Event'
              ? 'ATTENDS'
              : target.label === 'Event'
                ? 'PREPARES_FOR'
                : 'MENTIONS';

    const nowIso = new Date().toISOString();
    await upsertPersonalEdge({
      id: stableId('p_rel', `${relType}:${source.id}:${target.id}`),
      source: source.id,
      target: target.id,
      type: relType,
      properties: {
        since: nowIso,
        sourceFile: 'Manual Link',
        provenance: 'explicit',
      },
    });
    return getPersonalState();
  });
}

export async function removePersonalLink(relId: string): Promise<PersonalStateResponse> {
  await ensurePersonalStoreReady();
  return serializePersonalWrite(async () => {
    await runPersonalQuery(
      'MATCH ()-[r {id: $id, scenarioId: $scenarioId}]->() DELETE r',
      { id: relId, scenarioId: PERSONAL_SCENARIO },
      { readOnly: false }
    );
    return getPersonalState();
  });
}

export async function createPersonalMeeting(input: {
  title: string;
  startsAt: string;
  location?: string;
  projectId?: string;
}): Promise<PersonalStateResponse> {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) throw new PersonalInputError('Meeting title is required.');
  const ts = Date.parse(input.startsAt);
  if (Number.isNaN(ts)) throw new PersonalInputError('Please provide a valid date and time.');
  const isoStart = new Date(ts).toISOString();
  await ensurePersonalStoreReady();

  return serializePersonalWrite(async () => {
    const graph = await getPersonalGraph();
    const id = 'p_evt_' + randomUUID().replace(/-/g, '').slice(0, 12);
    const pos = pickCoordinates(graph.nodes);
    const loc = input.location?.trim() || '';
    const nowIso = new Date().toISOString();

    const eventNode: GraphNode = {
      id,
      label: 'Event',
      title: cleanTitle,
      subtitle: formatHumanDate(isoStart) + (loc ? ` · ${loc}` : ''),
      x: pos.x,
      y: pos.y,
      properties: {
        startsAt: isoStart,
        startsIn: formatStartsIn(isoStart),
        location: loc,
        content: [cleanTitle, loc].filter(Boolean).join(' '),
        sourceFile: 'Manual Meeting',
        modifiedAt: nowIso,
        provenance: 'explicit',
      },
    };
    await upsertPersonalNode(eventNode);

    if (input.projectId) {
      const proj = graph.nodes.find((n) => n.id === input.projectId && n.label === 'Project');
      if (proj) {
        await upsertPersonalEdge({
          id: stableId('p_rel', `PREPARES_FOR:${proj.id}:${id}`),
          source: proj.id,
          target: id,
          type: 'PREPARES_FOR',
          properties: { since: nowIso, sourceFile: 'Manual Meeting', provenance: 'explicit' },
        });
      }
    }
    return getPersonalState();
  });
}

const PERSONAL_SCAN_IGNORE = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.venv',
  'venv',
]);
const PERSONAL_SCAN_EXTS = new Set([
  '.md',
  '.txt',
  '.ics',
  '.eml',
  '.pdf',
  '.pptx',
  '.docx',
  '.doc',
  '.rtf',
  '.tex',
  '.bib',
  '.xlsx',
  '.csv',
]);

export async function scanPersonalLocalFolder(
  rawPath: string,
  projectId?: string
): Promise<PersonalSyncResult> {
  const trimmed = rawPath.trim();
  if (!trimmed) throw new PersonalInputError('Enter a local folder path to scan.');
  const expanded =
    trimmed === '~'
      ? homedir()
      : trimmed.startsWith('~/') || trimmed.startsWith('~\\')
        ? join(homedir(), trimmed.slice(2))
        : trimmed;
  const root = resolve(isAbsolute(expanded) ? expanded : resolve(projectRoot, expanded));

  let info;
  try {
    info = await stat(root);
  } catch {
    throw new PersonalInputError('Folder not found: ' + root);
  }
  if (!info.isDirectory()) {
    throw new PersonalInputError('Path must point to a folder.');
  }

  const found: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 4 || found.length >= 80) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (found.length >= 80) break;
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!PERSONAL_SCAN_IGNORE.has(entry.name)) await walk(full, depth + 1);
      } else if (entry.isFile() && PERSONAL_SCAN_EXTS.has(extname(entry.name).toLowerCase())) {
        found.push(full);
      }
    }
  }
  await walk(root, 0);

  if (found.length === 0) {
    const state = await getPersonalState();
    return {
      ...state,
      importedCount: 0,
      summary: `No supported files (.md, .txt, .ics, .eml, .pdf, .pptx, .docx) found in ${basename(root)}.`,
    };
  }

  let imported = 0;
  for (const absPath of found) {
    const details = await stat(absPath);
    if (details.size > 20 * 1024 * 1024) continue;
    const textContent = await extractTextFromFilePath(absPath, 40_000);
    const relName = relative(root, absPath).split(sep).join('/');
    await capturePersonalItem({
      file: {
        name: relName,
        size: details.size,
        lastModified: details.mtime.toISOString(),
        textContent,
      },
      projectId,
    });
    imported += 1;
  }

  const state = await getPersonalState();
  return {
    ...state,
    importedCount: imported,
    summary: `Imported ${imported} file${imported === 1 ? '' : 's'} from ${basename(root)} into your private graph.`,
  };
}
