import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scenarioId = 'presentation_prep';

interface GraphResponse {
  nodes: Array<{ id: string; label: string; title: string }>;
  relationships: Array<{ id: string; source: string; target: string; type: string }>;
}

interface Nudge {
  id: string;
  title: string;
  cypherPattern: string;
  pathTraceSteps: unknown[];
  evidence?: Array<{ label: string; sourceFile: string; provenance: string }>;
  resolutionAction?: { type: string; label: string; targetNodeId: string };
}

interface ResetResponse {
  graph: GraphResponse;
  nudges: Nudge[];
  nodeCount: number;
  relationshipCount: number;
}

interface QueryResponse {
  answer: string;
  source: string;
  referencedNodeIds: string[];
  cypherExecuted: string;
}

async function findFreePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolveListen, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolveListen);
  });
  const address = probe.address();
  if (!address || typeof address === 'string') {
    probe.close();
    throw new Error('Could not allocate a smoke-test port.');
  }
  const port = address.port;
  await new Promise<void>((resolveClose, reject) => {
    probe.close((error) => error ? reject(error) : resolveClose());
  });
  return port;
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {}
): Promise<{ status: number; body: T }> {
  const response = await fetch(baseUrl + path, init);
  const body = await response.json() as T & { error?: string };
  assert.equal(response.ok, true, path + ' returned HTTP ' + response.status + ': ' + (body.error ?? ''));
  return { status: response.status, body };
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function waitForServer(
  child: ChildProcess,
  baseUrl: string,
  output: () => string
): Promise<void> {
  const deadline = Date.now() + 30_000;
  let lastError = 'server did not become ready';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('Smoke server exited early (' + child.exitCode + '): ' + output());
    }
    try {
      const response = await fetch(baseUrl + '/api/health', { method: 'POST' });
      if (response.ok) return;
      lastError = 'health returned HTTP ' + response.status;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(250);
  }
  throw new Error('Smoke server did not start: ' + lastError + '\n' + output());
}

async function stopServer(child: ChildProcess): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()));
  child.kill('SIGTERM');
  const graceful = await Promise.race([
    exited.then(() => true),
    delay(5_000).then(() => false),
  ]);
  if (graceful) return true;
  child.kill('SIGKILL');
  return Promise.race([
    exited.then(() => true),
    delay(2_000).then(() => false),
  ]);
}

async function main(): Promise<void> {
  const port = await findFreePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  let serverOutput = '';
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk: Buffer) => {
    serverOutput = (serverOutput + chunk.toString()).slice(-8000);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    serverOutput = (serverOutput + chunk.toString()).slice(-8000);
  });

  let resetComplete = false;
  let report: Record<string, unknown> = {};
  try {
    await waitForServer(child, baseUrl, () => serverOutput);

    const health = await requestJson<{
      ok: boolean;
      relate: { available: boolean; version?: string };
      database: { available: boolean; nodeCount: number; relationshipCount: number };
    }>(baseUrl, '/api/health', { method: 'POST' });
    assert.equal(health.body.ok, true, 'Relate health should be ok.');
    assert.equal(health.body.relate.available, true, 'Relate CLI should be available.');
    assert.equal(health.body.database.available, true, 'Relate database should be available.');

    const initialReset = await requestJson<ResetResponse>(
      baseUrl,
      '/api/ambient/reset',
      postJson({ scenarioId })
    );
    const baselineGraph = await requestJson<GraphResponse>(
      baseUrl,
      '/api/graph/' + scenarioId
    );
    const baselineNudges = await requestJson<Nudge[]>(
      baseUrl,
      '/api/nudges/' + scenarioId
    );
    assert.ok(Array.isArray(baselineGraph.body.nodes) && baselineGraph.body.nodes.length > 0);
    assert.ok(Array.isArray(baselineGraph.body.relationships));
    assert.ok(Array.isArray(baselineNudges.body));
    assert.ok(
      baselineNudges.body.every((nudge) =>
        typeof nudge.cypherPattern === 'string' &&
        Array.isArray(nudge.pathTraceSteps) &&
        Array.isArray(nudge.evidence) &&
        nudge.evidence.length > 0 &&
        Boolean(nudge.resolutionAction)
      ),
      'Nudges should include Cypher patterns, path trace steps, structured evidence, and resolution actions.'
    );

    // Verify normal_workday multi-hop transitive blocker & real temporal staleness
    const workdayNudges = await requestJson<Nudge[]>(baseUrl, '/api/nudges/normal_workday');
    assert.ok(
      workdayNudges.body.some((nudge) => nudge.title.includes('PR #142') && nudge.title.includes('→')),
      'Normal workday should discover multi-hop transitive blocker chain via Cypher.'
    );
    assert.ok(
      workdayNudges.body.some((nudge) => nudge.title.includes('rfc_09_local_graph.md')),
      'Normal workday should detect temporal staleness on rfc_09_local_graph.md.'
    );

    // Verify closed-loop write-back: resolving doc_deck clears the stale-feedback nudge in Relate
    const staleBefore = baselineNudges.body.find((nudge) => nudge.id.startsWith('relate_stale_feedback_doc_deck_'));
    assert.ok(staleBefore, 'Baseline should contain a temporal stale-feedback nudge for doc_deck.');
    const resolveDeck = await requestJson<{
      nudges: Nudge[];
      updatedNode?: { id: string };
    }>(baseUrl, '/api/ambient/resolve', postJson({
      scenarioId,
      nudgeId: staleBefore.id,
      actionType: 'mark_deck_updated',
      targetNodeId: 'doc_deck',
    }));
    assert.equal(resolveDeck.body.updatedNode?.id, 'doc_deck');
    assert.equal(
      resolveDeck.body.nudges.some((nudge) => nudge.id === staleBefore.id),
      false,
      'Updating doc_deck modifiedAt should clear the temporal stale-feedback nudge.'
    );

    // Verify closed-loop write-back: marking task done clears the multi-hop blocker nudge
    const resolveTask = await requestJson<{
      nudges: Nudge[];
      updatedNode?: { id: string };
    }>(baseUrl, '/api/ambient/resolve', postJson({
      scenarioId,
      nudgeId: 'relate_blocked_task_tsk_benchmarks',
      actionType: 'mark_task_done',
      targetNodeId: 'tsk_benchmarks',
    }));
    assert.equal(resolveTask.body.updatedNode?.id, 'tsk_benchmarks');
    assert.equal(
      resolveTask.body.nudges.some((nudge) => nudge.id === 'relate_blocked_task_tsk_benchmarks'),
      false,
      'Marking task Done should clear the blocker nudge.'
    );

    // Reset before scan + file_modified tests
    await requestJson<ResetResponse>(baseUrl, '/api/ambient/reset', postJson({ scenarioId }));

    // Verify file_modified updates doc_deck in place instead of creating a duplicate node
    const fileModified = await requestJson<{
      updatedNode?: { id: string };
      createdNode?: { id: string };
      graph: GraphResponse;
      nudges: Nudge[];
    }>(baseUrl, '/api/ambient/ingest', postJson({
      scenarioId,
      signalType: 'file_modified',
      title: 'File Modified: pitch_v2.pptx updated locally',
      content: 'Applied Slide 14 revisions from Sarah.',
      targetNodeId: 'doc_deck',
      relationshipType: 'NEEDS_REVIEW',
    }));
    assert.equal(fileModified.body.updatedNode?.id, 'doc_deck');
    assert.equal(fileModified.body.createdNode, undefined);
    assert.equal(fileModified.body.graph.nodes.length, baselineGraph.body.nodes.length);
    assert.equal(
      fileModified.body.nudges.some((nudge) => nudge.id.startsWith('relate_stale_feedback_doc_deck_')),
      false,
      'file_modified on doc_deck should resolve its temporal staleness nudge.'
    );

    // Reset before scan test so scan runs on clean baseline
    await requestJson<ResetResponse>(baseUrl, '/api/ambient/reset', postJson({ scenarioId }));

    const baselineNodeCount = baselineGraph.body.nodes.length;
    const baselineEdgeCount = baselineGraph.body.relationships.length;
    const scan = await requestJson<{
      scannedFiles: string[];
      addedOrUpdatedNodes: number;
      addedOrUpdatedEdges: number;
      graph: GraphResponse;
      nudges: Nudge[];
    }>(baseUrl, '/api/ambient/scan', postJson({ scenarioId }));
    assert.equal(scan.body.scannedFiles.length, 3);
    assert.ok(scan.body.graph.nodes.length > baselineNodeCount, 'Scan should add nodes.');
    assert.ok(scan.body.graph.relationships.length > baselineEdgeCount, 'Scan should add edges.');

    const graphAfterScan = await requestJson<GraphResponse>(
      baseUrl,
      '/api/graph/' + scenarioId
    );
    assert.ok(graphAfterScan.body.nodes.length > baselineNodeCount);
    assert.ok(graphAfterScan.body.relationships.length > baselineEdgeCount);
    const nudgesAfterScan = await requestJson<Nudge[]>(
      baseUrl,
      '/api/nudges/' + scenarioId
    );
    assert.ok(Array.isArray(nudgesAfterScan.body));

    const budgetNote = graphAfterScan.body.nodes.find((node) =>
      node.title === 'Budget Review — Q4 Executive Pitch'
    );
    assert.ok(budgetNote, 'The budget review note should be in the scanned graph.');

    const scanQuery = await requestJson<QueryResponse>(
      baseUrl,
      '/api/ambient/query',
      postJson({ scenarioId, question: 'budget review' })
    );
    assert.equal(scanQuery.body.source, 'local-graph', 'Smoke mode must use local Relate retrieval.');
    assert.ok(scanQuery.body.answer.includes('Budget Review'), 'Query should find the scanned note.');
    assert.ok(
      scanQuery.body.referencedNodeIds.includes(budgetNote.id),
      'Query should cite the scanned note ID.'
    );
    assert.ok(
      scanQuery.body.cypherExecuted.includes('ambient_document_search'),
      'Query for a Document should report the matching Document full-text Cypher.'
    );

    // Ensure full-text index is not polluted by JSON property keys like "checksum"
    const jsonKeyQuery = await requestJson<QueryResponse>(
      baseUrl,
      '/api/ambient/query',
      postJson({ scenarioId, question: 'checksum' })
    );
    assert.equal(
      jsonKeyQuery.body.referencedNodeIds.includes('doc_deck'),
      false,
      'Full-text index should not match internal JSON keys like checksum.'
    );

    const ingest = await requestJson<{
      createdNode?: { id: string; title: string };
      graph: GraphResponse;
    }>(baseUrl, '/api/ambient/ingest', postJson({
      scenarioId,
      signalType: 'email_feedback',
      title: 'Smoke Test Signal: Atlas budget update',
      content: 'Follow up on the Atlas budget figures before Friday.',
      targetNodeId: 'doc_deck',
      relationshipType: 'NEEDS_REVIEW',
    }));
    assert.ok(ingest.body.createdNode?.id, 'Signal ingestion should return the created node.');

    const signalQuery = await requestJson<QueryResponse>(
      baseUrl,
      '/api/ambient/query',
      postJson({ scenarioId, question: 'Atlas budget update' })
    );
    assert.equal(signalQuery.body.source, 'local-graph');
    assert.ok(signalQuery.body.answer.includes('Smoke Test Signal: Atlas budget update'));
    assert.ok(signalQuery.body.referencedNodeIds.includes(ingest.body.createdNode.id));

    const finalReset = await requestJson<ResetResponse>(
      baseUrl,
      '/api/ambient/reset',
      postJson({ scenarioId })
    );
    assert.equal(finalReset.body.nodeCount, initialReset.body.nodeCount);
    assert.equal(finalReset.body.relationshipCount, initialReset.body.relationshipCount);
    assert.equal(finalReset.body.graph.nodes.length, baselineNodeCount);
    assert.equal(finalReset.body.graph.relationships.length, baselineEdgeCount);
    assert.equal(
      finalReset.body.graph.nodes.some((node) => node.id.startsWith('scan_') || node.id.startsWith('signal_')),
      false,
      'Reset should remove scanned and ingested nodes.'
    );
    resetComplete = true;

    report = {
      smoke: 'PASS',
      port,
      health: {
        status: health.status,
        ok: health.body.ok,
        relateVersion: health.body.relate.version,
        nodeCount: health.body.database.nodeCount,
        relationshipCount: health.body.database.relationshipCount,
      },
      graph: {
        status: baselineGraph.status,
        nodes: baselineNodeCount,
        relationships: baselineEdgeCount,
      },
      nudges: {
        status: baselineNudges.status,
        count: baselineNudges.body.length,
      },
      graphAfterScan: {
        status: graphAfterScan.status,
        nodes: graphAfterScan.body.nodes.length,
        relationships: graphAfterScan.body.relationships.length,
      },
      nudgesAfterScan: {
        status: nudgesAfterScan.status,
        count: nudgesAfterScan.body.length,
      },
      scan: {
        status: scan.status,
        files: scan.body.scannedFiles.length,
        addedOrUpdatedNodes: scan.body.addedOrUpdatedNodes,
        addedOrUpdatedEdges: scan.body.addedOrUpdatedEdges,
        graphNodes: scan.body.graph.nodes.length,
        graphRelationships: scan.body.graph.relationships.length,
      },
      scannedQuery: {
        status: scanQuery.status,
        source: scanQuery.body.source,
        foundTitle: budgetNote.title,
        citedNode: scanQuery.body.referencedNodeIds.includes(budgetNote.id),
        usedFullTextSearch: scanQuery.body.cypherExecuted.includes('FULLTEXT INDEX'),
      },
      ingest: {
        status: ingest.status,
        nodeId: ingest.body.createdNode.id,
      },
      ingestedQuery: {
        status: signalQuery.status,
        foundSignal: signalQuery.body.answer.includes(ingest.body.createdNode.title),
      },
      reset: {
        status: finalReset.status,
        nodeCount: finalReset.body.nodeCount,
        relationshipCount: finalReset.body.relationshipCount,
        scenarioNodes: finalReset.body.graph.nodes.length,
        scenarioRelationships: finalReset.body.graph.relationships.length,
      },
    };
  } finally {
    if (!resetComplete && child.exitCode === null) {
      try {
        await requestJson<ResetResponse>(
          baseUrl,
          '/api/ambient/reset',
          postJson({ scenarioId })
        );
      } catch {
        // Preserve the original smoke failure; the child is still stopped below.
      }
    }
    const stopped = await stopServer(child);
    assert.equal(stopped, true, 'Smoke server should stop cleanly.');
    report.serverStopped = true;
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
