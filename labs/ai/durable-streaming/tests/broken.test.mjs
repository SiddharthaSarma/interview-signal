import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePlan, makeWorld, newClient, deliverInOrder, eventsOfType } from './helpers.mjs';
import { NaiveStreamClient } from '../src/broken.mjs';
import { canonicalJson } from '../src/canonical.mjs';
import { StreamClient } from '../src/stream-client.mjs';

// DO NOT USE NaiveStreamClient in application code. These tests pin each defect it
// demonstrates so the contrast with StreamClient is executable evidence.

test('broken: no dedupe — duplicate delivery creates duplicate cards, duplicate intents, and duplicated fragment text', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);

  const naive = new NaiveStreamClient(runId);
  const reference = new StreamClient({ runId });
  for (const event of events) {
    naive.applyEvent(event);
    naive.applyEvent(event);
    reference.applyEvent(event);
    reference.applyEvent(event);
  }
  assert.equal(reference.calls.size, 2, 'reference: one card per call_id');
  assert.equal(reference.intents.size, 2, 'reference: one intent per intent_id');
  assert.equal(reference.duplicates, events.length);
  const masterA = reference.calls.get('call_refund_a');
  assert.deepEqual(masterA.args, plan.steps[0].args);
  assert.equal(masterA.argsArrayMatch, true);

  const naiveA = naive.calls.filter((call) => call.call_id === 'call_refund_a');
  assert.equal(naiveA.length, 2, 'BUG: duplicate tool_call.start creates a second UI card');
  assert.equal(naiveA[0].status, 'streaming', 'BUG: first card never reaches assembled');
  assert.equal(naiveA[0].args, null, 'BUG: first card has no args at all; duplicate fragments only hit the last card');
  // The duplicate deltas each appended their fragment twice to the surviving card's
  // preview; the doubled fragment stream is not valid JSON.
  const expectedJsonLength = canonicalJson(plan.steps[0].args).length;
  assert.equal(naiveA[1].argsPreview.length, 2 * expectedJsonLength, 'BUG: duplicate deltas duplicated fragment text');
  assert.throws(() => JSON.parse(naiveA[1].argsPreview));
  assert.equal(naiveA[1].status, 'assembled');
  const naiveIntentsA = naive.intents.filter((intent) => intent.intent_id === 'intent_run_refund_01_call_refund_a');
  assert.equal(naiveIntentsA.length, 2, 'BUG: duplicate intent.persisted creates duplicate intents');
  assert.deepEqual(naive.results.map((receipt) => receipt.effect_id), [
    'effect_idem_run_refund_01_call_refund_a',
    'effect_idem_run_refund_01_call_refund_a',
    'effect_idem_run_refund_01_call_refund_b',
    'effect_idem_run_refund_01_call_refund_b',
  ]);
  assert.equal(reference.intents.size, 2);
  assert.equal(reference.terminalEffects.length, 2);
});

test('broken: first fragment is exposed as ready args before assembly; reference keeps args null until validated', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const firstDelta = events.find((event) => event.type === 'tool_call.args_delta');
  const naive = new NaiveStreamClient(runId);
  const reference = new StreamClient({ runId });
  for (const event of events) {
    if (event.seq > firstDelta.seq) break;
    naive.applyEvent(event);
    reference.applyEvent(event);
  }
  const naiveCall = naive.calls.at(-1);
  const referenceCall = reference.calls.get(naiveCall.call_id);
  assert.equal(naiveCall.call_id, 'call_refund_a');
  assert.deepEqual(naiveCall.args, { partial_preview: firstDelta.data.fragment }, 'BUG: partial fragment rendered as args');
  assert.equal(naiveCall.status, 'streaming');
  assert.equal(referenceCall.args, null);
  assert.equal(referenceCall.assembled, false);
  assert.equal(referenceCall.status, 'streaming');
  assert.equal(referenceCall.fragments.size, 1);
  assert.equal(reference.intents.size, 0, 'no intent has been persisted at this point in the log');
});

test('broken: out-of-order terminal mutates state after the terminal; reference buffers and keeps terminal immutable', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const terminal = events.at(-1);
  assert.equal(terminal.type, 'run.completed');
  // Cut just after call A's completion; everything through call B and the final step is missing.
  const cut = events.find(
    (event) =>
      event.type === 'intent.completed' && event.data.call_id === 'call_refund_a',
  );
  const cutIndex = events.indexOf(cut);
  const omitted = events.slice(cutIndex + 1, -1); // exclude terminal
  assert.ok(omitted.some((event) => event.type === 'intent.completed' && event.data.call_id === 'call_refund_b'));

  const naive = new NaiveStreamClient(runId);
  const reference = new StreamClient({ runId });
  for (const event of events.slice(0, cutIndex + 1)) {
    naive.applyEvent(event);
    reference.applyEvent(event);
  }
  // Terminal arrives while the middle events are missing.
  naive.applyEvent(terminal);
  const naiveEarly = naive.snapshot();
  reference.applyEvent(terminal);
  assert.equal(naiveEarly.terminal, true, 'BUG: terminal applied before the events it summarizes');
  assert.equal(naiveEarly.terminal_effects.length, 2, 'terminal claims two effects while only one intent is complete');
  assert.equal(naiveEarly.results.length, 1, 'only one receipt was actually processed before the terminal');
  assert.equal(naiveEarly.intents.length, 1, 'only call A has been persisted; call B has not even started');
  assert.equal(reference.terminal, false, 'reference buffers the future terminal event');
  assert.equal(reference.cursor, cut.seq);

  // The missing middle events arrive late (after the terminal was rendered by naive).
  for (const event of omitted) {
    naive.applyEvent(event);
    reference.applyEvent(event);
  }
  assert.equal(naive.terminal, true);
  assert.equal(naive.status, 'completed');
  assert.equal(naive.results.length, 2, 'BUG: a late intent.completed mutated state after the terminal');
  assert.equal(naive.intents.find((intent) => intent.call_id === 'call_refund_b').status, 'COMPLETED');
  assert.equal(naive.cursor, events.at(-2).seq, 'BUG: cursor regressed from the terminal seq to an earlier event');
  assert.ok(naive.cursor < terminal.seq);
  assert.equal(reference.cursor, terminal.seq, 'reference drains the buffered terminal last');
  assert.equal(reference.terminal, true);
  assert.equal(reference.status, 'completed');
  assert.equal(reference.intents.get('intent_run_refund_01_call_refund_b').status, 'COMPLETED');
  assert.equal(reference.terminalEffects.length, 2);
  assert.equal(reference.lateIgnored.length, 0);
  assert.equal(reference.appliedCount, events.length);
  const live = new StreamClient({ runId });
  deliverInOrder(live, world.store);
  assert.deepEqual(reference.snapshotState(), live.snapshotState());
});

test('broken: heartbeats are ignored and missed gaps go undetected; reference reports replay_needed', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const cut = eventsOfType(world.store, runId, 'intent.persisted')[0];
  const naive = new NaiveStreamClient(runId);
  const reference = new StreamClient({ runId });
  const prefix = world.store.all(runId).filter((event) => event.seq <= cut.seq);
  for (const event of prefix) {
    naive.applyEvent(event);
    reference.applyEvent(event);
  }
  const heartbeat = world.store.heartbeat(runId, world.clock.now());
  assert.equal(naive.heartbeat(heartbeat, world.clock.now()), 'ignored');
  assert.equal(reference.heartbeat(heartbeat, world.clock.now()), 'replay_needed');
  assert.equal(reference.gapDetected, true);
  assert.equal(naive.cursor, cut.seq, 'the broken client has no way to notice the log advanced');
  assert.equal(reference.cursor, cut.seq);
  assert.equal(typeof naive.reconnect, 'undefined', 'BUG: no backfill/replay path at all');
  assert.equal(world.store.isTerminal(runId), true);
});

test('broken: re-delivering an old event moves the cursor backwards; reference ignores it', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const naive = new NaiveStreamClient(runId);
  const reference = new StreamClient({ runId });
  for (const event of events.slice(0, 4)) {
    naive.applyEvent(event);
    reference.applyEvent(event);
  }
  assert.equal(naive.cursor, 4);
  assert.equal(reference.cursor, 4);
  naive.applyEvent(events[0]);
  reference.applyEvent(events[0]);
  assert.equal(naive.cursor, 1, 'BUG: cursor regresses to the re-delivered old seq');
  assert.equal(reference.cursor, 4, 'cursor is the last contiguously applied seq and never regresses');
  assert.equal(reference.duplicates, 1);
});

test('reference client never owns execution: replaying the complete trace cannot create a new effect', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const effectsBefore = world.tool.effectCount();
  const attemptsBefore = world.tool.attempts.length;
  const client = new StreamClient({ runId });
  for (let round = 0; round < 3; round += 1) client.reconnect(world.store, { pageSize: 2 });
  assert.equal(world.tool.effectCount(), effectsBefore);
  assert.equal(world.tool.attempts.length, attemptsBefore);
  assert.equal(client.status, 'completed');
  assert.equal(newClient(world, plan).status, 'idle');
});
