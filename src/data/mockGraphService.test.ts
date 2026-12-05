import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getScenarios,
  setActiveScenarioId,
  getActiveScenarioId,
  getNudges,
  getGraphNeighborhood,
  evaluateLocalGraphQuery,
  queryContext,
} from './mockGraphService';

test('getScenarios returns both Presentation Prep and Normal Workday scenarios', () => {
  const scenarios = getScenarios();
  assert.equal(scenarios.length, 2);
  assert.equal(scenarios[0].id, 'presentation_prep');
  assert.equal(scenarios[1].id, 'normal_workday');
});

test('getNudges returns proactive nudges with transparent path traces for active scenario', async () => {
  setActiveScenarioId('presentation_prep');
  assert.equal(getActiveScenarioId(), 'presentation_prep');

  const prepNudges = await getNudges();
  assert.equal(prepNudges.length, 4);
  assert.ok(
    prepNudges.some((n) =>
      n.title.includes("Q4 Pitch Deck hasn't been updated since Sarah's feedback")
    )
  );
  for (const nudge of prepNudges) {
    assert.ok(nudge.pathTraceSteps.length >= 2);
    assert.ok(nudge.cypherPattern.startsWith('MATCH'));
  }

  const workdayNudges = await getNudges('normal_workday');
  assert.equal(workdayNudges.length, 3);
  assert.ok(workdayNudges.some((n) => n.title.includes('PR #142')));
});

test('getGraphNeighborhood resolves 1-hop connected nodes and incident edges accurately', async () => {
  const neighborhood = await getGraphNeighborhood('evt_pitch', 'presentation_prep');
  assert.equal(neighborhood.centerNode.id, 'evt_pitch');
  assert.equal(neighborhood.centerNode.label, 'Event');

  const connectedIds = neighborhood.connectedNodes.map((n) => n.id);
  assert.ok(connectedIds.includes('doc_deck'));
  assert.ok(connectedIds.includes('per_sarah'));
  assert.ok(connectedIds.includes('tsk_benchmarks'));
  assert.ok(connectedIds.includes('prj_horizon'));

  for (const rel of neighborhood.relationships) {
    assert.ok(rel.source === 'evt_pitch' || rel.target === 'evt_pitch');
  }
});

test('evaluateLocalGraphQuery and queryContext return grounded answers and node citations', async () => {
  const deckResult = evaluateLocalGraphQuery(
    'Why is the pitch deck flagged?',
    'presentation_prep'
  );
  assert.equal(deckResult.source, 'local-graph');
  assert.ok(deckResult.answer.includes('pitch_v2.pptx'));
  assert.ok(deckResult.referencedNodeIds.includes('doc_deck'));
  assert.ok(deckResult.referencedNodeIds.includes('doc_feedback'));

  const sarahResult = await queryContext(
    'Summarize everything connected to Sarah',
    'presentation_prep'
  );
  assert.ok(sarahResult.answer.includes('Sarah Chen'));
  assert.ok(sarahResult.referencedNodeIds.includes('per_sarah'));

  const alexResult = await queryContext(
    'Summarize everything connected to Alex Rivera',
    'normal_workday'
  );
  assert.ok(alexResult.answer.includes('Alex Rivera'));
  assert.ok(alexResult.referencedNodeIds.includes('per_alex'));
});
