import test from 'node:test';
import assert from 'node:assert/strict';
import { Command, END, START } from '../src/langgraph-adapter.mjs';
import { fixtureRequest, makeApp, requestInput, threadConfig } from './helpers.mjs';

async function collect(stream) {
  const events = [];
  const iterator = stream[Symbol.asyncIterator]();
  while (true) {
    const { value, done } = await iterator.next();
    if (done) return { events, result: value };
    events.push(value);
  }
}

const DURABLE_LIFECYCLE = new Set([
  'run_started',
  'node_started',
  'node_finished',
  'checkpoint_saved',
  'interrupt',
  'run_resumed',
  'run_completed',
  'run_crashed',
  'run_cancelled'
]);

test('single-mode stream yields payloads directly: updates keyed by node, messages [chunk, metadata], custom raw, checkpoints snapshots', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');

  // updates: payload is { [nodeName]: update }, one per completed node.
  const updatesRun = await collect(app.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: 'updates' }));
  assert.equal(updatesRun.result.status, 'completed');
  const updateNodes = updatesRun.events.map((payload) => Object.keys(payload)[0]);
  assert.deepEqual(updateNodes, ['classify', 'lookup_order', 'propose_refund', 'check_policy', 'execute_refund', 'respond']);
  for (const payload of updatesRun.events) assert.equal(Array.isArray(payload), false, 'single mode yields payload, not [mode,payload]');
  assert.equal(updatesRun.events[0].classify.intent, 'refund');
  assert.equal(updatesRun.events.find((p) => p.execute_refund).execute_refund.refund.refundId, 'rf_001');
  assert.equal(updatesRun.events.find((p) => p.respond).respond.status, 'refunded');

  // messages: payload is [assistantMessageChunk, metadata]; token deltas from the model.
  const messageApp = makeApp().app;
  const messagesRun = await collect(messageApp.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: 'messages' }));
  assert.equal(messagesRun.result.status, 'completed');
  assert.deepEqual(
    messagesRun.events.map(([message]) => message.content),
    ['Auto-approval path: ', '$25.00 ', 'refund eligible.']
  );
  for (const [message, metadata] of messagesRun.events) {
    assert.equal(message.role, 'assistant');
    assert.equal(metadata.node, 'propose_refund');
    assert.equal(metadata.step, 2);
    assert.equal(metadata.threadId, request.threadId);
    assert.equal(metadata.runId, `run-${request.threadId}-1`);
  }

  // custom: payload is whatever the node wrote (progress/policy/committed hints).
  const customApp = makeApp().app;
  const customRun = await collect(customApp.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: 'custom' }));
  assert.equal(customRun.result.status, 'completed');
  assert.deepEqual(customRun.events.map((payload) => payload.type), ['progress', 'policy_decision', 'refund_committed']);
  assert.equal(customRun.events[0].stage, 'lookup_order');
  assert.equal(customRun.events[1].outcome, 'authorized');
  assert.equal(customRun.events[2].refundId, 'rf_001');

  // checkpoints: payload mirrors {values, next, config, metadata, tasks}.
  const cpApp = makeApp().app;
  const cpRun = await collect(cpApp.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: 'checkpoints' }));
  assert.equal(cpRun.result.status, 'completed');
  assert.equal(cpRun.events.length, 7, 'initial checkpoint + one per node');
  assert.deepEqual(cpRun.events[0].next, ['classify']);
  assert.equal(cpRun.events[0].metadata.source, 'input');
  assert.equal(cpRun.events[0].metadata.node, START);
  assert.equal(cpRun.events[0].config.configurable.checkpoint_id, 'cp-thread-small-auto-1');
  assert.deepEqual(cpRun.events[0].tasks.map((task) => task.name), ['classify']);
  assert.equal(cpRun.events[1].next[0], 'lookup_order');
  assert.equal(cpRun.events[1].metadata.node, 'classify');
  assert.equal(cpRun.events[1].metadata.step, 1);
  assert.deepEqual(cpRun.events[6].next, []);
  assert.equal(cpRun.events[6].metadata.node, 'respond');
  assert.equal(cpRun.events[6].metadata.step, 6);
  assert.ok(cpRun.events[6].config.configurable.checkpoint_id.endsWith('-7'));
  assert.equal(cpRun.events[6].values.status, 'refunded');
});

test('multi-mode stream yields [mode, payload] tuples in fine-grained order; durable log holds only lifecycle events', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const { events, result } = await collect(
    app.graph.stream(requestInput(request), {
      ...threadConfig(request.threadId),
      streamMode: ['updates', 'custom', 'messages', 'checkpoints']
    })
  );
  assert.equal(result.status, 'completed');
  for (const event of events) {
    assert.equal(Array.isArray(event), true);
    assert.equal(event.length, 2);
    assert.ok(['updates', 'custom', 'messages', 'checkpoints'].includes(event[0]), `unexpected stream mode ${event[0]}`);
  }
  const modes = new Set(events.map(([mode]) => mode));
  assert.deepEqual([...modes].sort(), ['checkpoints', 'custom', 'messages', 'updates']);

  const indexOf = (predicate) => events.findIndex(([mode, payload]) => predicate(mode, payload));
  // Token deltas happen during propose_refund: after lookup's checkpoint, before propose's update/checkpoint.
  const lookupCheckpoint = indexOf((mode, payload) => mode === 'checkpoints' && payload.metadata.node === 'lookup_order');
  const firstToken = indexOf((mode, payload) => mode === 'messages' && payload[0].content === 'Auto-approval path: ');
  const proposeUpdate = indexOf((mode, payload) => mode === 'updates' && 'propose_refund' in payload);
  const proposeCheckpoint = indexOf((mode, payload) => mode === 'checkpoints' && payload.metadata.node === 'propose_refund');
  assert.ok(lookupCheckpoint < firstToken, 'token stream starts after the previous superstep checkpoint');
  assert.ok(firstToken < proposeUpdate, 'token deltas are fine-grained, before the node update');
  assert.ok(proposeUpdate < proposeCheckpoint, 'node update is streamed before its checkpoint snapshot');
  // Custom progress for lookup_order occurs during the node, before its update/checkpoint.
  const progress = indexOf((mode, payload) => mode === 'custom' && payload.type === 'progress');
  const lookupUpdate = indexOf((mode, payload) => mode === 'updates' && 'lookup_order' in payload);
  assert.ok(progress < lookupUpdate);
  // refund_committed custom event occurs during execute_refund, before its update/checkpoint.
  const committed = indexOf((mode, payload) => mode === 'custom' && payload.type === 'refund_committed');
  const executeUpdate = indexOf((mode, payload) => mode === 'updates' && 'execute_refund' in payload);
  assert.ok(committed < executeUpdate);
  // Initial checkpoint is the first streamed event.
  assert.equal(events[0][0], 'checkpoints');
  assert.equal(events[0][1].metadata.source, 'input');

  // Durable run log: lifecycle + checkpoints only. No token/custom/update ephemeral events.
  const durable = app.eventLog.forRun(result.runId);
  assert.ok(durable.length > 0);
  assert.ok(durable.every((event) => DURABLE_LIFECYCLE.has(event.type)), `unexpected durable types: ${[...new Set(durable.map((e) => e.type))]}`);
  const durableTypes = durable.map((event) => event.type);
  assert.equal(durableTypes[0], 'run_started');
  assert.equal(durableTypes.at(-1), 'run_completed');
  for (const ephemeral of ['updates', 'custom', 'messages', 'values']) assert.ok(!durableTypes.includes(ephemeral));
  assert.equal(durable.filter((event) => event.type === 'node_started').length, 6);
  assert.equal(durable.filter((event) => event.type === 'node_finished').length, 6);
  assert.equal(durable.filter((event) => event.type === 'checkpoint_saved').length, 7, 'initial + one per node');
  assert.equal(durable.filter((event) => event.type === 'run_completed').length, 1);
  // Durable IDs/seq/cursor contract.
  assert.deepEqual(durable.map((event) => event.seq), Array.from({ length: durable.length }, (_, i) => i + 1));
  for (const event of durable) {
    assert.equal(event.durable, true);
    assert.equal(event.eventId, `${result.runId}:${event.seq}`);
    assert.equal(event.runId, result.runId);
    assert.equal(event.threadId, request.threadId);
  }
  assert.equal(app.eventLog.read(result.runId, 0).length, durable.length);
  assert.deepEqual(app.eventLog.read(result.runId, durable.length - 2).map((event) => event.seq), [durable.length - 1, durable.length]);
  assert.deepEqual(app.eventLog.read(result.runId, durable.length), []);
  // Token deltas and custom payloads are NOT persisted in the durable log.
  const durableJson = JSON.stringify(durable);
  assert.ok(!durableJson.includes('Auto-approval path'), 'token text is stream-only, not durable');
  assert.ok(!durableJson.includes('"type":"policy_decision"'), 'custom progress hints are stream-only, not durable');
  assert.ok(!durableJson.includes('"updates"'));
  // Ephemeral event ordering is not replayed by the durable log; only lifecycle/checkpoint data is.
  assert.ok(events.some(([mode]) => mode === 'messages'));
  assert.ok(events.some(([mode]) => mode === 'custom'));
});

test('interrupt stream vs durable: stream stops at the pause; resume stream emits only new events; old tokens are not replayed', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1002');
  const modes = ['updates', 'custom', 'messages', 'checkpoints'];

  const first = await collect(app.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: modes }));
  assert.equal(first.result.status, 'interrupted');
  assert.equal(first.result.interrupt.node, 'approval_gate');
  assert.equal(first.result.interrupt.value.amountCents, 18000);
  // Streamed before the pause: updates for the four completed nodes; approval_gate has no update.
  const firstUpdates = first.events.filter(([mode]) => mode === 'updates').map(([, payload]) => Object.keys(payload)[0]);
  assert.deepEqual(firstUpdates, ['classify', 'lookup_order', 'propose_refund', 'check_policy']);
  // Messages: only the proposal's three tokens (the interrupted approval_gate is not a model node).
  assert.deepEqual(
    first.events.filter(([mode]) => mode === 'messages').map(([, payload]) => payload[0].content),
    ['Refund ', 'eligible: ', '$180.00; ', 'human approval required.']
  );
  // Custom: progress, policy, then approval_requested (emitted before interrupt()).
  assert.deepEqual(
    first.events.filter(([mode]) => mode === 'custom').map(([, payload]) => payload.type),
    ['progress', 'policy_decision', 'approval_requested']
  );
  // Checkpoints: initial + 4 nodes + the interrupt checkpoint (next: approval_gate, task has interrupts).
  const firstCheckpoints = first.events.filter(([mode]) => mode === 'checkpoints').map(([, payload]) => payload);
  assert.equal(firstCheckpoints.length, 6);
  assert.deepEqual(firstCheckpoints.at(-1).next, ['approval_gate']);
  assert.equal(firstCheckpoints.at(-1).metadata.source, 'interrupt');
  assert.equal(firstCheckpoints.at(-1).tasks[0].name, 'approval_gate');
  assert.equal(firstCheckpoints.at(-1).tasks[0].interrupts[0].value.amountCents, 18000);
  // No durable node_finished for the interrupted node, no execute/refund events yet.
  const beforeResume = app.eventLog.forRun(first.result.runId);
  const beforeTypes = beforeResume.map((event) => event.type);
  assert.equal(beforeTypes.at(-1), 'checkpoint_saved');
  assert.ok(beforeTypes.includes('interrupt'));
  assert.equal(beforeTypes.filter((type) => type === 'node_started').length, 5, '4 completed + approval_gate started');
  assert.equal(beforeTypes.filter((type) => type === 'node_finished').length, 4);
  assert.ok(!beforeTypes.includes('run_completed'));
  assert.equal(beforeResume.filter((event) => event.type === 'interrupt').length, 1);
  assert.equal(beforeResume.find((event) => event.type === 'interrupt').node, 'approval_gate');
  assert.equal(beforeResume.find((event) => event.type === 'interrupt').data.interrupt.type, 'refund_approval');
  assert.equal(app.provider.dispatches, 0);
  const interruptSeq = beforeResume.at(-1).seq;

  // Resume via stream with approval: only new events are emitted; pre-pause tokens are not replayed.
  const second = await collect(
    app.graph.stream(new Command({ resume: fixtures.approvals.approve_1002 }), { ...threadConfig(request.threadId), streamMode: modes })
  );
  assert.equal(second.result.status, 'completed');
  const secondUpdates = second.events.filter(([mode]) => mode === 'updates').map(([, payload]) => Object.keys(payload)[0]);
  assert.deepEqual(secondUpdates, ['approval_gate', 'execute_refund', 'respond']);
  assert.deepEqual(second.events.filter(([mode]) => mode === 'messages'), [], 'old token deltas are not replayed on resume');
  // approval_requested is re-emitted when approval_gate re-runs; refund_committed follows the write.
  const secondCustom = second.events.filter(([mode]) => mode === 'custom').map(([, payload]) => payload.type);
  assert.deepEqual(secondCustom, ['approval_requested', 'refund_committed']);
  assert.ok(!secondCustom.includes('policy_decision'), 'check_policy is not re-run');
  assert.ok(!secondCustom.includes('progress'), 'lookup_order is not re-run');
  const secondCheckpoints = second.events.filter(([mode]) => mode === 'checkpoints').map(([, payload]) => payload);
  assert.equal(secondCheckpoints.length, 3, 'approval_gate, execute_refund, respond');
  assert.deepEqual(secondCheckpoints[0].next, ['execute_refund']);
  assert.equal(secondCheckpoints[0].metadata.node, 'approval_gate');
  assert.deepEqual(secondCheckpoints[2].next, []);
  assert.equal(secondCheckpoints[2].values.status, 'refunded');
  // Durable: resume appended run_resumed + the new lifecycle; old events are unchanged (cursor replay).
  const afterResume = app.eventLog.forRun(first.result.runId);
  assert.equal(afterResume.filter((event) => event.type === 'run_started').length, 1);
  assert.equal(afterResume.filter((event) => event.type === 'run_resumed').length, 1);
  const runResumed = afterResume.filter((event) => event.type === 'run_resumed')[0];
  assert.equal(runResumed.data.mode, 'interrupt');
  assert.equal(runResumed.node, 'approval_gate');
  const newEvents = app.eventLog.read(first.result.runId, interruptSeq);
  assert.ok(newEvents.length > 0);
  assert.ok(newEvents.every((event) => event.seq > interruptSeq));
  assert.deepEqual(newEvents.map((event) => event.type).slice(0, 2), ['run_resumed', 'node_started']);
  assert.equal(newEvents.at(-1).type, 'run_completed');
  assert.ok(!JSON.stringify(afterResume).includes('Refund '), 'token deltas never enter the durable log');
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.ledger.evidence.filter((entry) => entry.type === 'dispatch').length, 1);
});

test('client stream disconnect does not cancel the durable run; checkpoint/ledger still complete', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const stream = app.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: ['updates', 'custom'] });
  const iterator = stream[Symbol.asyncIterator]();
  const first = await iterator.next();
  const second = await iterator.next();
  assert.equal(first.done, false);
  assert.equal(second.done, false);
  // Client goes away mid-stream (only two events consumed) — no cancellation signal was sent.
  await iterator.return();
  // The durable run continues to completion; poll in microtasks (no wall-clock assertion).
  let snapshot;
  for (let i = 0; i < 500; i++) {
    snapshot = await app.graph.getState(threadConfig(request.threadId));
    if (snapshot.values?.status === 'refunded' && snapshot.next.length === 0) break;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(snapshot.values.status, 'refunded', 'durable run completed even though the client stream disconnected');
  assert.equal(snapshot.next.length, 0);
  assert.equal(snapshot.values.refund.refundId, 'rf_001');
  assert.equal(app.provider.dispatches, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed']);
  const durableTypes = app.eventLog.typesFor('run-' + request.threadId + '-1');
  assert.equal(durableTypes[0], 'run_started');
  assert.equal(durableTypes.at(-1), 'run_completed');
  // A later client can rebuild from the durable log/state without replaying the lost tokens.
  const replayed = app.eventLog.read('run-' + request.threadId + '-1', 0);
  assert.ok(replayed.some((event) => event.type === 'run_completed'));
  assert.ok(!JSON.stringify(replayed).includes('Auto-approval path'));
});

test('pre-aborted signal cancels the run before any node executes; durable log records run_cancelled', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const controller = new AbortController();
  controller.abort();
  const { events, result } = await collect(
    app.graph.stream(requestInput(request), { ...threadConfig(request.threadId), streamMode: ['updates', 'custom', 'checkpoints'], signal: controller.signal })
  );
  assert.equal(result.status, 'cancelled');
  assert.equal(result.state.refund, undefined);
  assert.deepEqual(events.filter(([mode]) => mode === 'updates'), []);
  assert.deepEqual(events.filter(([mode]) => mode === 'custom'), []);
  assert.equal(events.filter(([mode]) => mode === 'checkpoints').length, 1, 'only the initial checkpoint snapshot is emitted');
  const durableTypes = app.eventLog.typesFor(result.runId);
  assert.deepEqual(durableTypes, ['run_started', 'checkpoint_saved', 'run_cancelled']);
  assert.equal(app.provider.dispatches, 0);
  assert.deepEqual(app.ledger.evidence, []);
  const cancelledEvent = app.eventLog.forRun(result.runId).at(-1);
  assert.equal(cancelledEvent.type, 'run_cancelled');
  assert.equal(cancelledEvent.node, 'classify');
  assert.equal(cancelledEvent.data.reason, 'client_signal_aborted');
});
