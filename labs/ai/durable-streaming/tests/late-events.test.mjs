import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePlan, makeWorld, newClient, deliverInOrder, eventsOfType } from './helpers.mjs';
import { StreamClient } from '../src/stream-client.mjs';
import { argsHash } from '../src/canonical.mjs';

test('out-of-order delivery is buffered and applied in seq order; duplicates in the buffer are harmless', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const client = new StreamClient({ runId });
  // Deliver every adjacent pair in reverse order: [2,1], [4,3], ...
  for (let i = 0; i + 1 < events.length; i += 2) {
    const future = client.applyEvent(events[i + 1]);
    assert.equal(future.buffered, true, `seq ${events[i + 1].seq} arrives before seq ${events[i].seq}`);
    assert.equal(future.applied, false);
    const applied = client.applyEvent(events[i]);
    assert.equal(applied.applied, true);
    assert.equal(applied.drained, 1, 'the buffered event is applied as soon as the gap closes');
    assert.equal(client.buffered.size, 0);
  }
  if (events.length % 2 === 1) client.applyEvent(events.at(-1));
  assert.equal(client.cursor, world.store.lastSeq(runId));
  assert.equal(client.appliedCount, events.length);
  assert.equal(client.duplicates, 0);
  assert.equal(client.status, 'completed');
  assert.equal(client.terminal, true);
  const live = new StreamClient({ runId });
  deliverInOrder(live, world.store);
  assert.deepEqual(client.snapshotState(), live.snapshotState());
});

test('a terminal event that arrives early is buffered until every earlier event is applied', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const terminal = events.at(-1);
  assert.equal(terminal.type, 'run.completed');
  const beforeTerminal = events.at(-2);
  const client = new StreamClient({ runId });
  const prefixResult = deliverInOrder(client, world.store, { untilSeq: beforeTerminal.seq - 1 });
  assert.ok(prefixResult > 0);
  const buffered = client.applyEvent(terminal);
  assert.equal(buffered.buffered, true, 'the terminal event is held because the final step event is missing');
  assert.equal(client.terminal, false);
  assert.equal(client.status, 'running');
  const closing = client.applyEvent(beforeTerminal);
  assert.equal(closing.applied, true);
  assert.equal(closing.drained, 1);
  assert.equal(client.terminal, true);
  assert.equal(client.status, 'completed');
  assert.equal(client.cursor, terminal.seq);
});

test('events appended after a terminal are late: cursor advances, terminal state and UI cards stay immutable', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  const baseline = client.snapshotState();
  const terminalSeqBefore = client.terminalSeq;
  assert.equal(client.status, 'completed');
  assert.equal(client.cancelRequested, false);
  assert.equal(client.terminalEffects.length, 2);
  assert.equal(client.calls.size, 2);
  assert.equal(client.intents.size, 2);

  // A racing/buggy worker appends events after the terminal. In a correct harness this
  // cannot happen; the client must still refuse to rewrite what the user already saw.
  const late = [];
  const append = (type, data = {}, step_id = null) => {
    late.push(world.store.append(runId, { type, step_id, data }));
  };
  append('cancel.requested', { reason: 'late_cancel' });
  append('step.started', { index: 9, kind: 'tool', call_id: 'call_late', tool: 'issue_refund' }, 'step_late_0');
  append('tool_call.start', { call_id: 'call_late', tool: 'issue_refund', arg_mode: 'fragmented' }, 'step_late_0');
  append('tool_call.args_delta', { call_id: 'call_late', tool: 'issue_refund', fragment_index: 0, fragment: '{"payment_id":"pay_late"', final: false }, 'step_late_0');
  append('tool_call.args_delta', { call_id: 'call_late', tool: 'issue_refund', fragment_index: 1, fragment: ',"amount_cents":1}', final: true }, 'step_late_0');
  const lateArgs = { payment_id: 'pay_late', amount_cents: 1 };
  append('tool_call.assembled', { call_id: 'call_late', tool: 'issue_refund', args: lateArgs, args_hash: argsHash(lateArgs), fragment_count: 2 }, 'step_late_0');
  append('intent.persisted', { intent_id: 'intent_late', call_id: 'call_late', tool: 'issue_refund', args: lateArgs, args_hash: argsHash(lateArgs), idempotency_key: 'idem_late', policy_decision: 'PENDING' }, 'step_late_0');
  append('intent.sent', { intent_id: 'intent_late', call_id: 'call_late', idempotency_key: 'idem_late' }, 'step_late_0');
  append('intent.completed', { intent_id: 'intent_late', call_id: 'call_late', receipt: { effect_id: 'effect_idem_late' }, reconciled: false }, 'step_late_0');
  append('step.completed', { call_id: 'call_late', outcome: 'effect' }, 'step_late_0');
  append('run.failed', { reason: 'late_failure', effects_committed: [] });
  append('run.cancelled', { reason: 'late_cancel', effects_committed: [] });
  append('run.completed', { result: 'late rewrite', effects_committed: [{ intent_id: 'intent_late' }] });
  const lateTypes = late.map((event) => event.type);

  const results = [];
  for (const event of late) results.push(client.applyEvent(event));
  assert.equal(results.every((r) => r.applied === true && r.late === true), true);
  assert.equal(client.cursor, world.store.lastSeq(runId), 'the cursor still advances over late events');
  assert.deepEqual(client.lateIgnored.map((entry) => entry.type), lateTypes);
  assert.equal(client.lateIgnored.length, late.length);
  assert.equal(client.lateIgnored[0].seq, terminalSeqBefore + 1);
  // Nothing after the terminal changed the rendered state.
  assert.equal(client.terminal, true);
  assert.equal(client.terminalSeq, terminalSeqBefore);
  assert.equal(client.status, 'completed');
  assert.equal(client.result, plan.steps.at(-1).text);
  assert.equal(client.terminalEffects.length, 2);
  assert.equal(client.cancelRequested, false, 'a late cancel request does not rewrite the terminal outcome');
  assert.equal(client.calls.size, 2, 'no late tool card appeared');
  assert.equal(client.intents.size, 2, 'no late intent appeared');
  assert.equal(client.steps.size, baseline.steps.length, 'no late step appeared');
  const after = client.snapshotState();
  const { cursor, late_ignored, ...stateAfter } = after;
  const { cursor: baselineCursor, late_ignored: baselineLate, ...stateBaseline } = baseline;
  assert.equal(cursor, world.store.lastSeq(runId));
  assert.equal(baselineCursor, terminalSeqBefore);
  assert.deepEqual(baselineLate, []);
  assert.deepEqual(stateAfter, stateBaseline, 'everything except cursor and the late audit list is unchanged');
  assert.equal(client.calls.get('call_late'), undefined);

  // A fresh consumer replaying the whole log reaches the same terminal state and flags
  // the same late events; it does not hang waiting for a "correct" order that never comes.
  const rebuilt = new StreamClient({ runId });
  rebuilt.reconnect(world.store);
  assert.equal(rebuilt.cursor, world.store.lastSeq(runId));
  assert.equal(rebuilt.status, 'completed');
  assert.equal(rebuilt.result, plan.steps.at(-1).text);
  assert.equal(rebuilt.terminalEffects.length, 2);
  assert.deepEqual(rebuilt.lateIgnored.map((entry) => entry.type), lateTypes);
  assert.deepEqual(rebuilt.snapshotState(), client.snapshotState());
});

test('stale old events and duplicate event IDs are ignored without moving the cursor backwards', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const client = new StreamClient({ runId });
  deliverInOrder(client, world.store);
  const baseline = client.snapshotState();
  const cursorBefore = client.cursor;
  const duplicatesBefore = client.duplicates;

  // Exact re-delivery of an already-seen event.
  const resent = client.applyEvent(events[0]);
  assert.equal(resent.duplicate, true);
  assert.equal(resent.applied, false);
  assert.equal(client.cursor, cursorBefore, 'cursor is monotonic');
  assert.equal(client.duplicates, duplicatesBefore + 1);

  // An unseen event ID at an already-applied seq (e.g., another delivery path).
  const stale = client.applyEvent({
    run_id: runId,
    seq: 2,
    event_id: 'evt_stale_copy_000002',
    step_id: null,
    ts: 0,
    type: 'run.failed',
    data: { reason: 'stale' },
  });
  assert.equal(stale.duplicate, true);
  assert.equal(stale.applied, false);
  assert.equal(client.cursor, cursorBefore);
  assert.equal(client.duplicates, duplicatesBefore + 2);
  assert.equal(client.status, 'completed', 'the stale terminal event cannot rewrite the terminal state');
  assert.equal(client.terminalSeq, events.find((event) => event.type === 'run.completed').seq);
  assert.deepEqual(client.snapshotState(), baseline);
  // The stale event ID is now remembered, so a second copy is also a duplicate.
  assert.equal(client.applyEvent({ ...events[0], event_id: 'evt_stale_copy_000002' }).duplicate, true);
});

test('buffer conflict: two different event IDs at the same future seq are rejected; the gap can still close', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const client = new StreamClient({ runId });
  client.applyEvent(events[0]);
  assert.equal(client.cursor, 1);
  const future = client.applyEvent(events[2]); // seq 3, gap at seq 2
  assert.equal(future.buffered, true);
  const duplicateFuture = client.applyEvent(events[2]);
  assert.equal(duplicateFuture.duplicate, true);
  assert.equal(duplicateFuture.buffered, true);
  assert.equal(client.duplicates, 1);
  assert.throws(
    () =>
      client.applyEvent({
        run_id: runId,
        seq: 3,
        event_id: 'evt_conflicting_future_000003',
        step_id: null,
        ts: 0,
        type: 'note',
        data: {},
      }),
    /conflicting events at seq 3/,
  );
  assert.equal(client.cursor, 1, 'the conflicting frame did not advance the cursor');
  const fill = client.applyEvent(events[1]);
  assert.equal(fill.applied, true);
  assert.equal(fill.drained, 1);
  assert.equal(client.cursor, 3);
  assert.equal(client.buffered.size, 0);
  assert.equal(client.calls.size, 1, 'events 1..3 are run.started/step.started/tool_call.start; the buffer drained in order');
  assert.equal(client.steps.size, 1);
  assert.equal(client.calls.get('call_refund_a').status, 'streaming');
});
