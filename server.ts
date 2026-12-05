import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ambient/query', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
      res.status(503).json({
        error: 'GEMINI_API_KEY not configured; using local-first graph fallback.',
      });
      return;
    }

    const { question, graphContext } = req.body as {
      question?: string;
      graphContext?: unknown;
    };

    if (!question || typeof question !== 'string') {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = [
        'You are Ambient, a privacy-first Personal Ambient Intelligence (AmI) Assistant.',
        'Answer the user question concisely using ONLY the provided local property graph context (nodes, relationships, and proactive nudges).',
        'Cite exact node titles in backticks (e.g. `pitch_v2.pptx`, `Sarah Feedback Note.md`, `Q4 Executive Pitch`) and explicitly explain the graph relationship path (such as PREPARES_FOR, ATTENDS, BLOCKS, MENTIONS, NEEDS_REVIEW).',
        'Keep the answer clear, structured, and under 110 words.',
      ].join(' ');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Local Property Graph Context:\n${JSON.stringify(
          graphContext
        )}\n\nUser Question: ${question}`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: {
                type: Type.STRING,
                description:
                  'Concise markdown answer grounded in the local property graph.',
              },
              referencedNodeIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description:
                  'Array of node IDs from the provided graph that are referenced in the answer.',
              },
              cypherExecuted: {
                type: Type.STRING,
                description:
                  'Illustrative Cypher MATCH query representing the graph traversal used.',
              },
            },
            required: ['answer', 'referencedNodeIds', 'cypherExecuted'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        answer?: string;
        referencedNodeIds?: string[];
        cypherExecuted?: string;
      };

      res.json({
        answer: parsed.answer ?? '',
        referencedNodeIds: parsed.referencedNodeIds ?? [],
        cypherExecuted:
          parsed.cypherExecuted ?? 'MATCH (n)-[r]->(m) RETURN n, r, m',
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Gemini request failed';
      res.status(502).json({ error: message });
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
