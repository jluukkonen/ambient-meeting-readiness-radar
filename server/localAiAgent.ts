import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import {
  addPersonalLink,
  addWatchedPersonToProject,
  capturePersonalItem,
  createPersonalMeeting,
  createPersonalProject,
  getPersonalState,
  PersonalInputError,
  queryPersonalGraph,
  resolvePersonalRisk,
  updatePersonalNode,
  type PersonalStateResponse,
} from './personalRelate';
import type { ContextQueryResult, GraphNode } from '../src/data/mockGraphService';
import { extractTextFromUploadedFile } from './documentExtractor';

const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const PREFERRED_OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3.5:4b';
export const AMBIENT_VAULT_ROOT = resolve(
  process.env.AMBIENT_VAULT_DIR || join(homedir(), 'AmbientVault')
);

export interface AiProviderStatus {
  provider: 'ollama' | 'local-graph';
  model?: string;
  availableModels: string[];
  ollamaReachable: boolean;
  vaultRoot: string;
}

export interface TriageInput {
  text?: string;
  file?: {
    name: string;
    mimeType?: string;
    size?: number;
    lastModified?: string;
    textContent?: string;
    base64Content?: string;
  };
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

export interface CommitTriageInput {
  text?: string;
  file?: {
    name: string;
    mimeType?: string;
    size?: number;
    lastModified?: string;
    textContent?: string;
    base64Content?: string;
  };
  title: string;
  kind: 'email' | 'file' | 'task' | 'idea' | 'note';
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

export interface AgentChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface PersonalAgentResponse extends PersonalStateResponse {
  queryResult: ContextQueryResult & {
    model?: string;
    actionsTaken?: string[];
  };
}

function sanitizeSegment(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 64) || 'Inbox';
}

function normalizeTaskTitle(raw: string, projectTitle?: string): string {
  let title = raw.trim().replace(/^[`"'“”]+|[`"'“”]+$/g, '').trim();
  title = title.replace(/^(?:please\s+)?(?:add|create|make)\s+(?:(?:me|us)\s+)?(?:a\s+)?task\s+(?:to\s+)?/i, '');

  if (projectTitle?.trim()) {
    const escapedProject = projectTitle.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    title = title.replace(new RegExp(`\\s+(?:for|in|under)\\s+${escapedProject}[.!?]?$`, 'i'), '');
  }

  title = title.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  if (!title) return raw.trim();
  return title[0].toUpperCase() + title.slice(1);
}

function sanitizeFolderRelativePath(folder: string): string {
  const segments = folder
    .split(/[\\/]+/)
    .map((part) => part.trim())
    .filter((part) => part && part !== '.' && part !== '..')
    .map(sanitizeSegment)
    .slice(0, 3);
  return segments.length > 0 ? segments.join('/') : 'Inbox';
}

function resolveInsideVault(relativeFolder: string, fileName: string): string {
  const safeFolder = sanitizeFolderRelativePath(relativeFolder);
  const safeBase = sanitizeSegment(basename(fileName)) || 'untitled.txt';
  const targetDir = resolve(AMBIENT_VAULT_ROOT, safeFolder);
  if (!targetDir.startsWith(AMBIENT_VAULT_ROOT + sep) && targetDir !== AMBIENT_VAULT_ROOT) {
    throw new PersonalInputError('Invalid vault folder path.');
  }
  const ext = extname(safeBase);
  const stem = ext ? safeBase.slice(0, -ext.length) : safeBase;
  let candidate = join(targetDir, safeBase);
  let counter = 2;
  while (existsSync(candidate) && counter < 50) {
    candidate = join(targetDir, `${stem}-${counter}${ext}`);
    counter += 1;
  }
  return candidate;
}

export async function saveFileToVault(
  folder: string,
  file: { name: string; textContent?: string; base64Content?: string }
): Promise<string> {
  const targetPath = resolveInsideVault(folder, file.name);
  await mkdir(resolve(targetPath, '..'), { recursive: true });
  if (file.base64Content) {
    const buffer = Buffer.from(file.base64Content, 'base64');
    await writeFile(targetPath, buffer);
  } else {
    await writeFile(targetPath, file.textContent ?? '', 'utf8');
  }
  return targetPath;
}

export async function moveVaultFileForNode(
  nodeId: string,
  targetFolder?: string,
  targetProjectId?: string
): Promise<PersonalStateResponse & { newVaultPath?: string; summary: string }> {
  const state = await getPersonalState();
  const node = state.graph.nodes.find((n) => n.id === nodeId);
  if (!node) throw new PersonalInputError('Item not found.');

  const targetProj = targetProjectId
    ? state.projects.find((p) => p.id === targetProjectId)
    : undefined;
  const resolvedFolder = sanitizeFolderRelativePath(
    targetFolder?.trim() ||
      (targetProj ? `Projects/${sanitizeSegment(targetProj.title)}` : 'Inbox')
  );

  let newVaultPath: string | undefined;
  const currentVaultPath =
    typeof node.properties.vaultPath === 'string' ? node.properties.vaultPath : undefined;

  if (currentVaultPath && existsSync(currentVaultPath)) {
    const resolvedCurrent = resolve(currentVaultPath);
    if (!resolvedCurrent.startsWith(AMBIENT_VAULT_ROOT + sep)) {
      throw new PersonalInputError('File is outside AmbientVault.');
    }
    const desiredDir = resolve(AMBIENT_VAULT_ROOT, resolvedFolder);
    const alreadyInTargetDir = resolve(resolvedCurrent, '..') === desiredDir;
    if (!alreadyInTargetDir) {
      const nextPath = resolveInsideVault(resolvedFolder, basename(resolvedCurrent));
      await mkdir(resolve(nextPath, '..'), { recursive: true });
      await rename(resolvedCurrent, nextPath);
      newVaultPath = nextPath;
      const relVault = relative(AMBIENT_VAULT_ROOT, nextPath);
      await attachVaultPathToNode(node, nextPath, relVault);
    } else {
      newVaultPath = resolvedCurrent;
    }
  }

  if (targetProjectId) {
    await addPersonalLink({
      sourceId: node.id,
      targetId: targetProjectId,
      relationshipType: 'MENTIONS',
    });
  }

  const finalState = await getPersonalState();
  const destLabel = targetProj ? targetProj.title : resolvedFolder;
  const summary = newVaultPath
    ? `Moved "${node.title}" to ~/AmbientVault/${relative(AMBIENT_VAULT_ROOT, newVaultPath)} & linked to ${destLabel}.`
    : `Fed "${node.title}" to ${destLabel}.`;
  return { ...finalState, newVaultPath, summary };
}

export async function openVaultFile(vaultPath: string): Promise<void> {
  if (process.platform !== 'darwin') {
    throw new PersonalInputError('Open File is only supported on macOS.');
  }
  const resolved = resolve(vaultPath);
  if (!resolved.startsWith(AMBIENT_VAULT_ROOT + sep)) {
    throw new PersonalInputError('Can only open files inside ~/AmbientVault.');
  }
  if (!existsSync(resolved)) {
    throw new PersonalInputError('File no longer exists at ' + resolved);
  }
  await new Promise<void>((res, rej) => {
    execFile('open', [resolved], (err) => (err ? rej(err) : res()));
  });
}

export async function revealVaultFile(vaultPath: string): Promise<void> {
  if (process.platform !== 'darwin') {
    throw new PersonalInputError('Reveal in Finder is only supported on macOS.');
  }
  const resolved = resolve(vaultPath);
  if (!resolved.startsWith(AMBIENT_VAULT_ROOT + sep)) {
    throw new PersonalInputError('Can only reveal files inside ~/AmbientVault.');
  }
  if (!existsSync(resolved)) {
    throw new PersonalInputError('File no longer exists at ' + resolved);
  }
  await new Promise<void>((res, rej) => {
    execFile('open', ['-R', resolved], (err) => (err ? rej(err) : res()));
  });
}

export async function getAiProviderStatus(): Promise<AiProviderStatus> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) throw new Error('Ollama returned ' + response.status);
    const data = (await response.json()) as { models?: Array<{ name?: string }> };
    const names = (data.models ?? [])
      .map((m) => m.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
    if (names.length === 0) {
      return {
        provider: 'local-graph',
        availableModels: [],
        ollamaReachable: true,
        vaultRoot: AMBIENT_VAULT_ROOT,
      };
    }

    const picked =
      names.find((n) => n === PREFERRED_OLLAMA_MODEL) ??
      names.find((n) => n.startsWith('qwen3.5')) ??
      names.find((n) => n.startsWith('qwen3')) ??
      names.find((n) => n.startsWith('hermes')) ??
      names[0];

    return {
      provider: 'ollama',
      model: picked,
      availableModels: names,
      ollamaReachable: true,
      vaultRoot: AMBIENT_VAULT_ROOT,
    };
  } catch {
    return {
      provider: 'local-graph',
      availableModels: [],
      ollamaReachable: false,
      vaultRoot: AMBIENT_VAULT_ROOT,
    };
  }
}

interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{
    function: {
      name: string;
      arguments: Record<string, unknown>;
    };
  }>;
}

async function callOllamaChat(payload: {
  model: string;
  messages: OllamaChatMessage[];
  format?: 'json';
  tools?: unknown[];
  think?: boolean;
  temperature?: number;
}): Promise<OllamaChatMessage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: payload.model,
        messages: payload.messages,
        stream: false,
        think: payload.think ?? false,
        ...(payload.format ? { format: payload.format } : {}),
        ...(payload.tools ? { tools: payload.tools } : {}),
        options: {
          temperature: payload.temperature ?? 0.2,
          num_ctx: 8192,
          num_predict: 420,
        },
      }),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Ollama chat error (${response.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await response.json()) as { message?: OllamaChatMessage };
    if (!data.message) throw new Error('Ollama returned an empty message.');
    return data.message;
  } finally {
    clearTimeout(timer);
  }
}

function buildHeuristicTriage(input: TriageInput, state: PersonalStateResponse): TriageProposal {
  const rawText = input.text?.trim() ?? '';
  const file = input.file;
  const combined = [file?.name ?? '', rawText, file?.textContent ?? ''].filter(Boolean).join('\n');
  const lower = combined.toLowerCase();

  const isEmail =
    Boolean(file && extname(file.name).toLowerCase() === '.eml') ||
    /^(?:from|subject)\s*:/im.test(combined) ||
    (/<[^@\s]+@[^@\s]+\.[^>\s]+>/.test(combined.split('\n').slice(0, 5).join('\n')) &&
      /^to\s*:/im.test(combined));
  const isTask =
    !file &&
    !isEmail &&
    /^(?:[-*]\s*\[ ?\]\s*|todo\s*:|task\s*:|need to\b|finish\b|prepare\b|send\b|update\b|book\b|review\b|fix\b)/i.test(
      rawText
    );
  const isIdea = !file && !isEmail && /^idea\s*:/i.test(rawText);

  const kind: TriageProposal['kind'] = isEmail
    ? 'email'
    : file
      ? 'file'
      : isTask
        ? 'task'
        : isIdea
          ? 'idea'
          : 'note';

  // Match project by title OR topic/keyword hints in project.description
  let matchedProject = state.projects.find((p) => lower.includes(p.title.toLowerCase()));
  let matchedPerson: { name: string; email?: string } | undefined;
  let reasoning = 'Placed in Inbox based on local workspace context.';

  if (!matchedProject) {
    let bestScore = 0;
    let bestProj: (typeof state.projects)[number] | undefined;
    for (const proj of state.projects) {
      const keywords = proj.description
        .toLowerCase()
        .split(/[,;\n/|]+/)
        .map((k) => k.trim())
        .filter((k) => k.length >= 3);
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestProj = proj;
      }
    }
    if (bestProj && bestScore > 0) {
      matchedProject = bestProj;
      reasoning = `Matched topic keywords for project "${bestProj.title}".`;
    }
  }

  for (const proj of state.projects) {
    for (const person of proj.watchedPeople) {
      const emailMatch = person.email && lower.includes(person.email.toLowerCase());
      const nameMatch = person.name.length >= 3 && lower.includes(person.name.toLowerCase());
      if (emailMatch || nameMatch) {
        matchedProject = proj;
        matchedPerson = person;
        reasoning = `Matched watched person ${person.name} (WORKS_ON → ${proj.title}) in Relate.`;
        break;
      }
    }
    if (matchedPerson) break;
  }

  if (matchedProject && !matchedPerson) {
    reasoning = `Mentions your existing project "${matchedProject.title}".`;
  }

  // Match upcoming meeting by title or weekday
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const events = state.graph.nodes.filter((n) => n.label === 'Event');
  const matchedEvent = events.find((ev) => {
    if (lower.includes(ev.title.toLowerCase())) return true;
    if (typeof ev.properties.startsAt === 'string') {
      const d = new Date(ev.properties.startsAt);
      const dayName = weekdays[d.getDay()];
      if (dayName && new RegExp(`\\b${dayName}\\b`, 'i').test(lower)) return true;
    }
    return false;
  });

  if (matchedEvent && !matchedProject) {
    reasoning = `Linked to upcoming meeting "${matchedEvent.title}" from your calendar.`;
  }

  const subjectLine = combined.match(/^Subject\s*:\s*(.+)$/im)?.[1]?.trim();
  const firstLine = (rawText.split(/\r?\n/)[0] || '').trim().slice(0, 80);
  const title =
    subjectLine ||
    file?.name ||
    (firstLine || 'Captured Item');

  const suggestedTasks = combined
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*(?:[-*]\s*)?(?:TODO|ACTION)\s*[:\-]?\s*(.+)$/i)?.[1]?.trim())
    .filter((line): line is string => Boolean(line))
    .slice(0, 3);

  const suggestedFolder = matchedProject
    ? `Projects/${sanitizeSegment(matchedProject.title)}`
    : matchedEvent
      ? `Meetings/${sanitizeSegment(matchedEvent.title)}`
      : 'Inbox';

  return {
    kind,
    title,
    summary:
      rawText.slice(0, 140) ||
      (file ? `Local file ${file.name}` : 'Captured item'),
    reasoning,
    suggestedProjectId: matchedProject?.id,
    suggestedProjectTitle: matchedProject?.title,
    suggestedEventId: matchedEvent?.id,
    suggestedEventTitle: matchedEvent?.title,
    suggestedFolder,
    suggestedTasks,
    senderName: matchedPerson?.name,
    senderEmail: matchedPerson?.email,
    provider: 'local-graph',
  };
}

export async function triagePersonalCapture(input: TriageInput): Promise<TriageProposal> {
  if (!input.text?.trim() && !input.file) {
    throw new PersonalInputError('Provide a file, email, or note to triage.');
  }

  // Extract readable text from binary documents (.pdf, .docx, .pptx, .rtf, .tex) locally
  const extractedFileText = input.file
    ? await extractTextFromUploadedFile(input.file, 20_000)
    : undefined;
  const enrichedInput: TriageInput = input.file
    ? {
        ...input,
        file: {
          ...input.file,
          textContent: extractedFileText ?? input.file.textContent,
        },
      }
    : input;

  const extractedPreview = extractedFileText
    ? extractedFileText.replace(/\s+/g, ' ').trim().slice(0, 240)
    : undefined;

  const [state, aiStatus] = await Promise.all([getPersonalState(), getAiProviderStatus()]);
  const baseline = {
    ...buildHeuristicTriage(enrichedInput, state),
    extractedPreview,
  };

  if (aiStatus.provider !== 'ollama' || !aiStatus.model) {
    return baseline;
  }

  const events = state.graph.nodes
    .filter((n) => n.label === 'Event')
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.properties.startsAt, subtitle: e.subtitle }));

  const graphSnapshot = {
    projects: state.projects.map((p) => ({
      id: p.id,
      title: p.title,
      topicsAndKeywords: p.description || null,
      watchedPeople: p.watchedPeople,
    })),
    upcomingMeetings: events.slice(0, 15),
  };

  const itemPreview = {
    fileName: enrichedInput.file?.name ?? null,
    mimeType: enrichedInput.file?.mimeType ?? null,
    textExcerpt: [enrichedInput.text ?? '', enrichedInput.file?.textContent ?? '']
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3600),
  };

  const systemPrompt = [
    'You are Ambient, a local-first AI organizer backed by a Relate graph.',
    'Analyze the user item (including extracted PDF/DOCX/PPTX/LaTeX text when present) and the user\'s Relate graph snapshot (projects, watchedPeople, upcomingMeetings).',
    'Return ONLY a strict JSON object with these fields:',
    '{',
    '  "kind": "email" | "file" | "task" | "idea" | "note",',
    '  "title": "concise human title (max 80 chars)",',
    '  "summary": "1-sentence summary grounded in the actual document content",',
    '  "reasoning": "1 short sentence explaining why you chose this project/meeting/folder based on the content",',
    '  "suggestedProjectId": "exact id from projects or null",',
    '  "createNewProjectTitle": "only if no existing project fits and a clear new project name helps, else null",',
    '  "suggestedEventId": "exact id from upcomingMeetings or null",',
    '  "suggestedFolder": "Projects/<ProjectName> (or clean subfolder like Projects/<ProjectName>/Literature or Drafts) or Meetings/<MeetingName> or Inbox",',
    '  "suggestedTasks": ["0 to 3 concrete follow-up tasks grounded in the file/email content, else []"]',
    '}',
    'Rule: If the item comes from or mentions a person in watchedPeople, ALWAYS pick that person\'s projectId.',
  ].join('\n');

  try {
    const reply = await callOllamaChat({
      model: aiStatus.model,
      format: 'json',
      think: false,
      temperature: 0.15,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content:
            'Relate Graph Snapshot:\n' +
            JSON.stringify(graphSnapshot) +
            '\n\nNew Item:\n' +
            JSON.stringify(itemPreview),
        },
      ],
    });

    const parsed = JSON.parse(reply.content.trim()) as Partial<{
      kind: TriageProposal['kind'];
      title: string;
      summary: string;
      reasoning: string;
      suggestedProjectId: string | null;
      createNewProjectTitle: string | null;
      suggestedEventId: string | null;
      suggestedFolder: string;
      suggestedTasks: string[];
    }>;

    const validKind: TriageProposal['kind'] =
      parsed.kind && ['email', 'file', 'task', 'idea', 'note'].includes(parsed.kind)
        ? parsed.kind
        : baseline.kind;

    const validProject = state.projects.find((p) => p.id === parsed.suggestedProjectId);
    const validEvent = events.find((e) => e.id === parsed.suggestedEventId);

    const projectId = validProject?.id ?? baseline.suggestedProjectId;
    const projectTitle = validProject?.title ?? baseline.suggestedProjectTitle;
    const eventId = validEvent?.id ?? baseline.suggestedEventId;
    const eventTitle = validEvent?.title ?? baseline.suggestedEventTitle;

    const folder = sanitizeFolderRelativePath(
      parsed.suggestedFolder ||
        (projectTitle
          ? `Projects/${projectTitle}`
          : parsed.createNewProjectTitle
            ? `Projects/${parsed.createNewProjectTitle}`
            : eventTitle
              ? `Meetings/${eventTitle}`
              : baseline.suggestedFolder)
    );

    return {
      kind: validKind,
      title: (parsed.title?.trim() || baseline.title).slice(0, 100),
      summary: parsed.summary?.trim() || baseline.summary,
      reasoning: parsed.reasoning?.trim() || baseline.reasoning,
      suggestedProjectId: projectId,
      suggestedProjectTitle: projectTitle,
      createNewProjectTitle:
        !projectId && parsed.createNewProjectTitle?.trim()
          ? parsed.createNewProjectTitle.trim().slice(0, 60)
          : undefined,
      suggestedEventId: eventId,
      suggestedEventTitle: eventTitle,
      suggestedFolder: folder,
      suggestedTasks: Array.isArray(parsed.suggestedTasks)
        ? parsed.suggestedTasks
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 2)
            .map((t) => t.trim().slice(0, 120))
            .slice(0, 3)
        : baseline.suggestedTasks,
      senderName: baseline.senderName,
      senderEmail: baseline.senderEmail,
      extractedPreview,
      provider: 'ollama',
      model: aiStatus.model,
    };
  } catch (error) {
    console.warn(
      'Ollama triage failed, falling back to Relate heuristic:',
      error instanceof Error ? error.message : String(error)
    );
    return baseline;
  }
}

export async function commitPersonalTriage(
  input: CommitTriageInput
): Promise<CommitTriageResult> {
  let activeProjectId = input.projectId;
  let folder = sanitizeFolderRelativePath(input.vaultFolder || 'Inbox');

  if (!activeProjectId && input.createNewProjectTitle?.trim()) {
    const createdState = await createPersonalProject(input.createNewProjectTitle.trim());
    const newProj = createdState.projects.find(
      (p) => p.title.toLowerCase() === input.createNewProjectTitle!.trim().toLowerCase()
    );
    if (newProj) {
      activeProjectId = newProj.id;
      if (folder === 'Inbox') folder = `Projects/${sanitizeSegment(newProj.title)}`;
    }
  }

  let savedVaultPath: string | undefined;
  let extractedFileText: string | undefined;
  if (input.file) {
    [savedVaultPath, extractedFileText] = await Promise.all([
      saveFileToVault(folder, input.file),
      extractTextFromUploadedFile(input.file, 40_000),
    ]);
  } else if (input.kind === 'email' || input.kind === 'note' || input.kind === 'idea') {
    // Also persist clean Markdown note copy into ~/AmbientVault/ so everything organized lives on disk!
    const safeName = sanitizeSegment(input.title || 'note') + '.md';
    const mdBody = `# ${input.title}\n\n${input.text ?? ''}\n`;
    savedVaultPath = await saveFileToVault(folder, { name: safeName, textContent: mdBody });
  }

  const captured = await capturePersonalItem({
    text: input.text,
    file: input.file
      ? {
          name: input.file.name,
          mimeType: input.file.mimeType,
          size: input.file.size,
          lastModified: input.file.lastModified,
          textContent: extractedFileText ?? input.file.textContent,
        }
      : undefined,
    projectId: activeProjectId,
    eventId: input.eventId,
  });

  // Persist real vaultPath + refined title onto the captured Relate node
  const primaryCreated = captured.createdNodes[0];
  if (primaryCreated && (savedVaultPath || input.title)) {
    const extraContent =
      typeof primaryCreated.properties.content === 'string'
        ? primaryCreated.properties.content
        : input.text ?? '';
    await updatePersonalNode(primaryCreated.id, {
      title: input.title.trim() || primaryCreated.title,
      content: savedVaultPath
        ? `${extraContent}\n\n[Vault file: ${savedVaultPath}]`.trim()
        : extraContent,
    });
    // Also attach vaultPath & vaultFolder as native Relate properties cleanly
    if (savedVaultPath) {
      const stateNow = await getPersonalState();
      const node = stateNow.graph.nodes.find((n) => n.id === primaryCreated.id);
      if (node) {
        const relVault = relative(AMBIENT_VAULT_ROOT, savedVaultPath);
        await attachVaultPathToNode(node, savedVaultPath, relVault);
      }
    }
  }

  let createdTaskCount = 0;
  for (const taskText of (input.tasksToCreate ?? []).slice(0, 4)) {
    const trimmed = taskText.trim();
    if (!trimmed) continue;
    await capturePersonalItem({
      text: `TODO: ${trimmed}`,
      projectId: activeProjectId,
      eventId: input.eventId,
    });
    createdTaskCount += 1;
  }

  const finalState = await getPersonalState();
  const vaultRel = savedVaultPath ? `~/AmbientVault/${relative(AMBIENT_VAULT_ROOT, savedVaultPath)}` : '';
  return {
    ...finalState,
    vaultPath: savedVaultPath,
    createdTaskCount,
    summary: vaultRel
      ? `Filed to ${vaultRel} and linked in Relate${createdTaskCount ? ` (+${createdTaskCount} task${createdTaskCount === 1 ? '' : 's'})` : ''}.`
      : captured.summary,
  };
}

async function attachVaultPathToNode(
  node: GraphNode,
  vaultPath: string,
  vaultRelativePath: string
): Promise<void> {
  const { execFile: execFileRaw } = await import('node:child_process');
  const { delimiter: delim, dirname: dirn, join: pjoin, resolve: presolve } = await import('node:path');
  const { fileURLToPath: f2p } = await import('node:url');
  const dbPath = presolve(dirn(f2p(import.meta.url)), '..', 'data', 'personal.rl');
  const nextProps = {
    ...node.properties,
    vaultPath,
    vaultRelativePath,
    sourceFile: `~/AmbientVault/${vaultRelativePath}`,
  };
  const patch = {
    ...nextProps,
    propertiesJson: JSON.stringify(nextProps),
  };
  await new Promise<void>((res, rej) => {
    execFileRaw(
      process.env.RELATE_BIN || 'relate',
      [
        '--database',
        dbPath,
        '--json',
        '--param',
        `id=${JSON.stringify(node.id)}`,
        '--param',
        `patch=${JSON.stringify(patch)}`,
        'MATCH (n {id: $id, scenarioId: "personal"}) SET n += $patch RETURN n.id',
      ],
      {
        env: {
          ...process.env,
          PATH: [pjoin(homedir(), '.local', 'bin'), process.env.PATH ?? ''].filter(Boolean).join(delim),
        },
      },
      (err) => (err ? rej(err) : res())
    );
  });
}

const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'create_project',
      description: 'Create a new Project in the user\'s personal Relate graph.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Project name' },
          description: { type: 'string', description: 'Optional short description' },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'watch_person',
      description: 'Link a person (and optional email) to a project via WORKS_ON so their emails route automatically.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Person full name' },
          email: { type: 'string', description: 'Optional email address' },
          projectTitle: { type: 'string', description: 'Existing project title to watch them under' },
        },
        required: ['name', 'projectTitle'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: 'Add a new open Task and link it to an existing project or upcoming meeting.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Clear actionable task description' },
          projectTitle: { type: 'string', description: 'Optional existing project title' },
          meetingTitle: { type: 'string', description: 'Optional existing meeting title' },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_meeting',
      description: 'Add a meeting to the user\'s personal Relate graph.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Meeting title' },
          startsAt: { type: 'string', description: 'ISO 8601 date/time string' },
          location: { type: 'string', description: 'Optional room or call link' },
          projectTitle: { type: 'string', description: 'Optional existing project title' },
        },
        required: ['title', 'startsAt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'link_items',
      description: 'Connect two existing nodes in the personal Relate graph.',
      parameters: {
        type: 'object',
        properties: {
          sourceTitle: { type: 'string', description: 'Title of the first item (e.g. a file, email, or task)' },
          targetTitle: { type: 'string', description: 'Title of the second item (e.g. a project or meeting)' },
        },
        required: ['sourceTitle', 'targetTitle'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'resolve_item',
      description: 'Mark an existing task done or mark a risk/email/note as reviewed in Relate.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Title (or partial title) of the task or note to mark done/reviewed' },
        },
        required: ['title'],
      },
    },
  },
];

export async function runPersonalAgentChat(
  question: string,
  history: AgentChatTurn[] = []
): Promise<PersonalAgentResponse> {
  const [aiStatus, localResult, initialState] = await Promise.all([
    getAiProviderStatus(),
    queryPersonalGraph(question),
    getPersonalState(),
  ]);

  if (aiStatus.provider !== 'ollama' || !aiStatus.model) {
    return {
      ...initialState,
      queryResult: {
        ...localResult,
        actionsTaken: [],
      },
    };
  }

  const referencedSet = new Set(localResult.referencedNodeIds);
  const graphSummary = {
    todayIso: new Date().toISOString(),
    projects: initialState.projects,
    meetings: initialState.graph.nodes
      .filter((n) => n.label === 'Event')
      .map((e) => ({
        id: e.id,
        title: e.title,
        startsAt: e.properties.startsAt,
        location: e.properties.location,
        connectedTitles: initialState.graph.relationships
          .filter((r) => r.source === e.id || r.target === e.id)
          .map((r) => {
            const otherId = r.source === e.id ? r.target : r.source;
            const other = initialState.graph.nodes.find((n) => n.id === otherId);
            return other ? `${other.label}: ${other.title}` : null;
          })
          .filter(Boolean)
          .slice(0, 12),
      })),
    openItems: initialState.graph.nodes
      .filter(
        (n) =>
          (n.label === 'Document' || n.label === 'Task') &&
          n.properties.resolved !== true &&
          n.properties.status !== 'Done'
      )
      .sort((a, b) => Number(referencedSet.has(b.id)) - Number(referencedSet.has(a.id)))
      .slice(0, 25)
      .map((n) => ({
        id: n.id,
        label: n.label,
        title: n.title,
        kind: n.properties.kind,
        vaultPath: n.properties.vaultRelativePath,
        snippet:
          typeof n.properties.content === 'string'
            ? n.properties.content.slice(0, referencedSet.has(n.id) ? 1200 : 420)
            : '',
      })),
    activeAttentionItems: initialState.nudges.map((n) => ({
      title: n.title,
      suggestion: n.suggestion,
    })),
  };

  const systemPrompt = [
    'You are Ambient, a calm, local-first AI organizer running on the user\'s Mac backed by Relate.',
    'Use ONLY the live Relate graph state below (including extracted document excerpts from PDFs, Word docs, slides, and emails)—never invent meetings, people, or files.',
    'If the user asks you to take an action (create a project, watch a person, add a task, add a meeting, link items, or mark something done/reviewed), CALL the appropriate tool(s).',
    'For create_task, pass only the concise actionable task in title. Remove command framing such as "Add a task to" and keep the project name in projectTitle, not in the task title. Example: "Add a task to review methodology before Friday for Thesis" becomes title "Review methodology before Friday", projectTitle "Thesis".',
    'For meeting prep briefs, use concise bullet points (key files/notes, open tasks, suggested discussion points) under 180 words. For normal questions, stay under 120 words.',
    '',
    'Current Relate Graph State:',
    JSON.stringify(graphSummary),
  ].join('\n');

  const messages: OllamaChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: question },
  ];

  const actionsTaken: string[] = [];

  try {
    const firstReply = await callOllamaChat({
      model: aiStatus.model,
      messages,
      tools: AGENT_TOOLS,
      think: false,
      temperature: 0.2,
    });

    let finalAnswer = firstReply.content?.trim() || '';

    if (firstReply.tool_calls && firstReply.tool_calls.length > 0) {
      messages.push(firstReply);

      for (const call of firstReply.tool_calls.slice(0, 4)) {
        const fnName = call.function?.name;
        const args = call.function?.arguments ?? {};
        let toolOutput = '';

        try {
          const current = await getPersonalState();
          const findNode = (titleQuery: unknown, label?: GraphNode['label']) => {
            if (typeof titleQuery !== 'string' || !titleQuery.trim()) return undefined;
            const q = titleQuery.trim().toLowerCase();
            return current.graph.nodes.find(
              (n) =>
                (!label || n.label === label) &&
                (n.title.toLowerCase() === q || n.title.toLowerCase().includes(q))
            );
          };

          if (fnName === 'create_project' && typeof args.title === 'string') {
            await createPersonalProject(
              args.title,
              typeof args.description === 'string' ? args.description : ''
            );
            actionsTaken.push(`Created project "${args.title}"`);
            toolOutput = JSON.stringify({ ok: true, createdProject: args.title });
          } else if (
            fnName === 'watch_person' &&
            typeof args.name === 'string' &&
            typeof args.projectTitle === 'string'
          ) {
            let proj = findNode(args.projectTitle, 'Project');
            if (!proj) {
              const s = await createPersonalProject(args.projectTitle);
              proj = s.graph.nodes.find(
                (n) => n.label === 'Project' && n.title.toLowerCase() === args.projectTitle!.toString().toLowerCase()
              );
            }
            if (proj) {
              await addWatchedPersonToProject({
                name: args.name,
                email: typeof args.email === 'string' ? args.email : undefined,
                projectId: proj.id,
              });
              actionsTaken.push(`Linked ${args.name} → ${proj.title}`);
              toolOutput = JSON.stringify({ ok: true, person: args.name, project: proj.title });
            } else {
              toolOutput = JSON.stringify({ ok: false, error: 'Project not found' });
            }
          } else if (fnName === 'create_task' && typeof args.title === 'string') {
            const proj = findNode(args.projectTitle, 'Project');
            const evt = findNode(args.meetingTitle, 'Event');
            const taskTitle = normalizeTaskTitle(
              args.title,
              typeof args.projectTitle === 'string' ? args.projectTitle : proj?.title
            );
            await capturePersonalItem({
              text: `TODO: ${taskTitle}`,
              projectId: proj?.id,
              eventId: evt?.id,
            });
            actionsTaken.push(`Added task "${taskTitle}"`);
            toolOutput = JSON.stringify({ ok: true, task: taskTitle });
          } else if (
            fnName === 'create_meeting' &&
            typeof args.title === 'string' &&
            typeof args.startsAt === 'string'
          ) {
            const proj = findNode(args.projectTitle, 'Project');
            await createPersonalMeeting({
              title: args.title,
              startsAt: args.startsAt,
              location: typeof args.location === 'string' ? args.location : undefined,
              projectId: proj?.id,
            });
            actionsTaken.push(`Added meeting "${args.title}"`);
            toolOutput = JSON.stringify({ ok: true, meeting: args.title });
          } else if (
            fnName === 'link_items' &&
            typeof args.sourceTitle === 'string' &&
            typeof args.targetTitle === 'string'
          ) {
            const src = findNode(args.sourceTitle);
            const tgt = findNode(args.targetTitle);
            if (src && tgt) {
              await addPersonalLink({ sourceId: src.id, targetId: tgt.id });
              actionsTaken.push(`Linked "${src.title}" → "${tgt.title}"`);
              toolOutput = JSON.stringify({ ok: true, source: src.title, target: tgt.title });
            } else {
              toolOutput = JSON.stringify({ ok: false, error: 'Could not find one of the items' });
            }
          } else if (fnName === 'resolve_item' && typeof args.title === 'string') {
            const target = findNode(args.title);
            if (target) {
              await resolvePersonalRisk({
                nudgeId: '',
                actionType: target.label === 'Task' ? 'mark_task_done' : 'acknowledge',
                targetNodeId: target.id,
              });
              actionsTaken.push(`Marked "${target.title}" done/reviewed`);
              toolOutput = JSON.stringify({ ok: true, resolved: target.title });
            } else {
              toolOutput = JSON.stringify({ ok: false, error: 'Item not found' });
            }
          } else {
            toolOutput = JSON.stringify({ ok: false, error: 'Unsupported tool call' });
          }
        } catch (toolError) {
          toolOutput = JSON.stringify({
            ok: false,
            error: toolError instanceof Error ? toolError.message : 'Tool failed',
          });
        }

        messages.push({ role: 'tool', content: toolOutput });
      }

      const followUp = await callOllamaChat({
        model: aiStatus.model,
        messages,
        think: false,
        temperature: 0.2,
      });
      finalAnswer = followUp.content?.trim() || finalAnswer;
    }

    const updatedState = await getPersonalState();
    return {
      ...updatedState,
      queryResult: {
        answer:
          finalAnswer ||
          (actionsTaken.length > 0
            ? `Done — ${actionsTaken.join('; ')}.`
            : localResult.answer),
        source: 'local-graph',
        model: aiStatus.model,
        actionsTaken,
        referencedNodeIds: localResult.referencedNodeIds,
        cypherExecuted: localResult.cypherExecuted,
        timestamp: localResult.timestamp,
      },
    };
  } catch (error) {
    console.warn(
      'Ollama agent chat failed, falling back to local Relate query:',
      error instanceof Error ? error.message : String(error)
    );
    return {
      ...initialState,
      queryResult: {
        ...localResult,
        actionsTaken: [],
      },
    };
  }
}
