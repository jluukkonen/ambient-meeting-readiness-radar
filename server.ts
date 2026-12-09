import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  getGraphForScenario,
  getProactiveNudges,
  getRelateHealth,
  ingestAmbientSignal,
  isAmbientSignalType,
  isRelationshipType,
  isResolutionActionType,
  isScenarioId,
  queryRelateContextWithSubgraph,
  RelateInputError,
  resetRelateDemoGraph,
  resolveAmbientRisk,
  scanLocalWorkspace,
} from './server/relateClient';
import {
  addPersonalLink,
  addWatchedPersonToProject,
  capturePersonalItem,
  clearPersonalGraph,
  createPersonalMeeting,
  createPersonalProject,
  deletePersonalNode,
  getPersonalState,
  PersonalInputError,
  queryPersonalGraph,
  removePersonalLink,
  resolvePersonalRisk,
  scanPersonalLocalFolder,
  syncAppleMailForWatchedPeople,
  syncMacCalendar,
  updatePersonalNode,
} from './server/personalRelate';
import {
  commitPersonalTriage,
  getAiProviderStatus,
  moveVaultFileForNode,
  openVaultFile,
  revealVaultFile,
  runPersonalAgentChat,
  triagePersonalCapture,
} from './server/localAiAgent';

import type {
  AmbientResolveInput,
  AmbientSignalInput,
  ScenarioId,
} from './src/data/mockGraphService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '30mb' }));

  // Local-only CORS for the optional standalone macOS Desktop Drop-Orb (desktop/)
  app.use('/api/personal', (req, res, next) => {
    const origin = req.headers.origin;
    const isLocalOrigin =
      origin === 'null' ||
      (typeof origin === 'string' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
    if (isLocalOrigin && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/ambient/query', async (req, res) => {
    const { question, scenarioId: requestedScenarioId } = req.body as {
      question?: string;
      scenarioId?: string;
      graphContext?: unknown;
    };

    if (!question || typeof question !== 'string') {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }

    const scenarioId: ScenarioId = isScenarioId(requestedScenarioId ?? '')
      ? requestedScenarioId as ScenarioId
      : 'presentation_prep';

    const apiKey = process.env.GEMINI_API_KEY;
    const hasGemini = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.trim());
    let bundle;

    try {
      bundle = await queryRelateContextWithSubgraph(question, scenarioId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Relate context query failed';
      res.status(503).json({ error: message });
      return;
    }

    const { localAnswer, subgraph } = bundle;
    if (!hasGemini) {
      res.json(localAnswer);
      return;
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const geminiModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

      const systemInstruction = [
        'You are Ambient, a local-first Meeting Readiness Radar backed by Relate.',
        'Answer the user question concisely using ONLY the retrieved Relate subgraph and readiness risks.',
        'Cite exact node titles, timestamps, and relationship paths (AUTHORED_BY, PREPARES_FOR, ATTENDS, BLOCKS, MENTIONS, NEEDS_REVIEW).',
        'Keep the answer clear, evidence-based, and under 110 words.',
      ].join(' ');

      const supportsThinkingLevel = /gemini-(?:[3-9]|\d{2})/i.test(geminiModel);
      const response = await ai.models.generateContent({
        model: geminiModel,
        contents:
          'Retrieved Relate Subgraph:\n' +
          JSON.stringify(subgraph) +
          '\n\nUser Question: ' +
          question,
        config: {
          systemInstruction,
          ...(supportsThinkingLevel
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: {
                type: Type.STRING,
                description: 'Concise markdown answer grounded in the retrieved Relate subgraph.',
              },
              referencedNodeIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Array of node IDs from the retrieved Relate subgraph.',
              },
            },
            required: ['answer', 'referencedNodeIds'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        answer?: string;
        referencedNodeIds?: string[];
      };
      // Always return the actual Cypher executed by Relate, never an LLM-invented query.
      res.json({
        answer: parsed.answer ?? localAnswer.answer,
        referencedNodeIds:
          parsed.referencedNodeIds && parsed.referencedNodeIds.length > 0
            ? parsed.referencedNodeIds
            : localAnswer.referencedNodeIds,
        cypherExecuted: localAnswer.cypherExecuted,
        source: 'gemini',
        timestamp: localAnswer.timestamp,
      });
    } catch (error) {
      console.warn(
        'Gemini synthesis failed, returning local Relate answer:',
        error instanceof Error ? error.message : String(error)
      );
      res.json(localAnswer);
    }
  });

  app.get('/api/graph/:scenarioId', async (req, res) => {
    const { scenarioId } = req.params;
    if (!isScenarioId(scenarioId)) {
      res.status(400).json({ error: 'Unknown scenarioId.' });
      return;
    }

    try {
      res.json(await getGraphForScenario(scenarioId));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Relate graph query failed';
      res.status(503).json({ error: message });
    }
  });

  app.get('/api/nudges/:scenarioId', async (req, res) => {
    const { scenarioId } = req.params;
    if (!isScenarioId(scenarioId)) {
      res.status(400).json({ error: 'Unknown scenarioId.' });
      return;
    }

    try {
      res.json(await getProactiveNudges(scenarioId));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Relate nudge query failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/health', async (_req, res) => {
    const health = await getRelateHealth();
    res.status(health.ok ? 200 : 503).json(health);
  });

  app.post('/api/ambient/ingest', async (req, res) => {
    const body = (req.body ?? {}) as Partial<AmbientSignalInput>;
    if (!isScenarioId(body.scenarioId ?? '')) {
      res.status(400).json({ error: 'A valid scenarioId is required.' });
      return;
    }
    if (!isAmbientSignalType(body.signalType)) {
      res.status(400).json({ error: 'Unsupported signalType.' });
      return;
    }
    if (typeof body.title !== 'string' || typeof body.content !== 'string') {
      res.status(400).json({ error: 'Title and content are required.' });
      return;
    }
    if (
      body.relationshipType !== undefined &&
      !isRelationshipType(body.relationshipType)
    ) {
      res.status(400).json({ error: 'Unsupported relationshipType.' });
      return;
    }
    if (body.targetNodeId !== undefined && typeof body.targetNodeId !== 'string') {
      res.status(400).json({ error: 'targetNodeId must be a string.' });
      return;
    }

    try {
      const result = await ingestAmbientSignal(body as AmbientSignalInput);
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof RelateInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Ambient signal write failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/ambient/scan', async (req, res) => {
    const body = (req.body ?? {}) as {
      scenarioId?: unknown;
      workspacePath?: unknown;
    };
    if (typeof body.scenarioId !== 'string' || !isScenarioId(body.scenarioId)) {
      res.status(400).json({ error: 'A valid scenarioId is required.' });
      return;
    }
    if (body.workspacePath !== undefined && typeof body.workspacePath !== 'string') {
      res.status(400).json({ error: 'workspacePath must be a string.' });
      return;
    }

    try {
      const result = await scanLocalWorkspace(
        body.scenarioId,
        body.workspacePath as string | undefined
      );
      res.json(result);
    } catch (error) {
      if (error instanceof RelateInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Local workspace scan failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/ambient/resolve', async (req, res) => {
    const body = (req.body ?? {}) as Partial<AmbientResolveInput>;
    if (!isScenarioId(body.scenarioId ?? '')) {
      res.status(400).json({ error: 'A valid scenarioId is required.' });
      return;
    }
    if (!isResolutionActionType(body.actionType)) {
      res.status(400).json({ error: 'Unsupported actionType.' });
      return;
    }
    if (typeof body.targetNodeId !== 'string' || !body.targetNodeId.trim()) {
      res.status(400).json({ error: 'targetNodeId is required.' });
      return;
    }

    try {
      const result = await resolveAmbientRisk({
        scenarioId: body.scenarioId as ScenarioId,
        nudgeId: typeof body.nudgeId === 'string' ? body.nudgeId : '',
        actionType: body.actionType,
        targetNodeId: body.targetNodeId,
        note: typeof body.note === 'string' ? body.note : undefined,
      });
      res.json(result);
    } catch (error) {
      if (error instanceof RelateInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Risk resolution failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/ambient/reset', async (req, res) => {
    const requestedScenarioId = (req.body ?? {}).scenarioId;
    if (
      requestedScenarioId !== undefined &&
      !isScenarioId(requestedScenarioId)
    ) {
      res.status(400).json({ error: 'Unknown scenarioId.' });
      return;
    }

    try {
      const result = await resetRelateDemoGraph(
        isScenarioId(requestedScenarioId) ? requestedScenarioId : 'presentation_prep'
      );
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Relate reset failed';
      res.status(503).json({ error: message });
    }
  });

  // --- Personal "My Week" Workspace API (stored privately in gitignored ./data/personal.rl) ---
  app.get('/api/personal/state', async (_req, res) => {
    try {
      res.json(await getPersonalState());
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Personal workspace unavailable';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/capture', async (req, res) => {
    try {
      const result = await capturePersonalItem(req.body ?? {});
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Capture failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/sync-calendar', async (_req, res) => {
    try {
      res.json(await syncMacCalendar());
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Mac Calendar sync failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/sync-mail', async (_req, res) => {
    try {
      res.json(await syncAppleMailForWatchedPeople());
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Mail sync failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/projects', async (req, res) => {
    const body = (req.body ?? {}) as { title?: unknown; description?: unknown };
    if (typeof body.title !== 'string') {
      res.status(400).json({ error: 'Project title is required.' });
      return;
    }
    try {
      res.status(201).json(
        await createPersonalProject(
          body.title,
          typeof body.description === 'string' ? body.description : ''
        )
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Project creation failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/watch-person', async (req, res) => {
    const body = (req.body ?? {}) as {
      name?: unknown;
      email?: unknown;
      projectId?: unknown;
    };
    if (typeof body.projectId !== 'string') {
      res.status(400).json({ error: 'projectId is required.' });
      return;
    }
    try {
      res.status(201).json(
        await addWatchedPersonToProject({
          name: typeof body.name === 'string' ? body.name : '',
          email: typeof body.email === 'string' ? body.email : undefined,
          projectId: body.projectId,
        })
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not link person to project';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/resolve', async (req, res) => {
    const body = (req.body ?? {}) as Partial<Omit<AmbientResolveInput, 'scenarioId'>>;
    if (!isResolutionActionType(body.actionType)) {
      res.status(400).json({ error: 'Unsupported actionType.' });
      return;
    }
    if (typeof body.targetNodeId !== 'string' || !body.targetNodeId.trim()) {
      res.status(400).json({ error: 'targetNodeId is required.' });
      return;
    }
    try {
      res.json(
        await resolvePersonalRisk({
          nudgeId: typeof body.nudgeId === 'string' ? body.nudgeId : '',
          actionType: body.actionType,
          targetNodeId: body.targetNodeId,
          note: typeof body.note === 'string' ? body.note : undefined,
        })
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not update personal graph';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/query', async (req, res) => {
    const { question } = (req.body ?? {}) as { question?: unknown };
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    try {
      res.json(await queryPersonalGraph(question));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Personal query failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/clear', async (_req, res) => {
    try {
      res.json(await clearPersonalGraph());
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not clear personal workspace';
      res.status(503).json({ error: message });
    }
  });

  app.patch('/api/personal/nodes/:nodeId', async (req, res) => {
    const { nodeId } = req.params;
    const body = (req.body ?? {}) as {
      title?: unknown;
      content?: unknown;
      status?: unknown;
      location?: unknown;
      startsAt?: unknown;
    };
    try {
      res.json(
        await updatePersonalNode(nodeId, {
          title: typeof body.title === 'string' ? body.title : undefined,
          content: typeof body.content === 'string' ? body.content : undefined,
          status: typeof body.status === 'string' ? body.status : undefined,
          location: typeof body.location === 'string' ? body.location : undefined,
          startsAt: typeof body.startsAt === 'string' ? body.startsAt : undefined,
        })
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not update item';
      res.status(503).json({ error: message });
    }
  });

  app.delete('/api/personal/nodes/:nodeId', async (req, res) => {
    try {
      res.json(await deletePersonalNode(req.params.nodeId));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not delete item';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/links', async (req, res) => {
    const body = (req.body ?? {}) as {
      sourceId?: unknown;
      targetId?: unknown;
      relationshipType?: unknown;
    };
    if (typeof body.sourceId !== 'string' || typeof body.targetId !== 'string') {
      res.status(400).json({ error: 'sourceId and targetId are required.' });
      return;
    }
    try {
      res.status(201).json(
        await addPersonalLink({
          sourceId: body.sourceId,
          targetId: body.targetId,
          relationshipType: isRelationshipType(body.relationshipType)
            ? body.relationshipType
            : undefined,
        })
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not create link';
      res.status(503).json({ error: message });
    }
  });

  app.delete('/api/personal/links/:relId', async (req, res) => {
    try {
      res.json(await removePersonalLink(req.params.relId));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not remove link';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/events', async (req, res) => {
    const body = (req.body ?? {}) as {
      title?: unknown;
      startsAt?: unknown;
      location?: unknown;
      projectId?: unknown;
    };
    if (typeof body.title !== 'string' || typeof body.startsAt !== 'string') {
      res.status(400).json({ error: 'Meeting title and date/time are required.' });
      return;
    }
    try {
      res.status(201).json(
        await createPersonalMeeting({
          title: body.title,
          startsAt: body.startsAt,
          location: typeof body.location === 'string' ? body.location : undefined,
          projectId: typeof body.projectId === 'string' ? body.projectId : undefined,
        })
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not create meeting';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/scan-folder', async (req, res) => {
    const body = (req.body ?? {}) as { folderPath?: unknown; projectId?: unknown };
    if (typeof body.folderPath !== 'string' || !body.folderPath.trim()) {
      res.status(400).json({ error: 'Folder path is required.' });
      return;
    }
    try {
      res.json(
        await scanPersonalLocalFolder(
          body.folderPath,
          typeof body.projectId === 'string' && body.projectId.trim()
            ? body.projectId
            : undefined
        )
      );
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Folder scan failed';
      res.status(503).json({ error: message });
    }
  });

  app.get('/api/personal/ai-status', async (_req, res) => {
    res.json(await getAiProviderStatus());
  });

  app.post('/api/personal/triage', async (req, res) => {
    try {
      res.json(await triagePersonalCapture(req.body ?? {}));
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'AI triage failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/commit-triage', async (req, res) => {
    try {
      res.status(201).json(await commitPersonalTriage(req.body ?? {}));
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not file item into vault';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/agent', async (req, res) => {
    const body = (req.body ?? {}) as {
      question?: unknown;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };
    if (typeof body.question !== 'string' || !body.question.trim()) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    try {
      res.json(
        await runPersonalAgentChat(
          body.question.trim(),
          Array.isArray(body.history) ? body.history : []
        )
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Personal agent failed';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/reveal-file', async (req, res) => {
    const { vaultPath } = (req.body ?? {}) as { vaultPath?: unknown };
    if (typeof vaultPath !== 'string' || !vaultPath.trim()) {
      res.status(400).json({ error: 'vaultPath is required.' });
      return;
    }
    try {
      await revealVaultFile(vaultPath);
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not open Finder';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/open-file', async (req, res) => {
    const { vaultPath } = (req.body ?? {}) as { vaultPath?: unknown };
    if (typeof vaultPath !== 'string' || !vaultPath.trim()) {
      res.status(400).json({ error: 'vaultPath is required.' });
      return;
    }
    try {
      await openVaultFile(vaultPath);
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not open file';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/personal/move-item', async (req, res) => {
    const { nodeId, targetProjectId, targetFolder } = (req.body ?? {}) as {
      nodeId?: unknown;
      targetProjectId?: unknown;
      targetFolder?: unknown;
    };
    if (typeof nodeId !== 'string' || !nodeId.trim()) {
      res.status(400).json({ error: 'nodeId is required.' });
      return;
    }
    try {
      const result = await moveVaultFileForNode(
        nodeId.trim(),
        typeof targetFolder === 'string' ? targetFolder : undefined,
        typeof targetProjectId === 'string' ? targetProjectId : undefined
      );
      res.json(result);
    } catch (error) {
      if (error instanceof PersonalInputError) {
        res.status(400).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not move item';
      res.status(503).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ambient server running on http://localhost:${PORT}`);
  });
}

startServer();
