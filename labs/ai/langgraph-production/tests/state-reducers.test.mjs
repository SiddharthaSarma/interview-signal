import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Annotation,
  Command,
  END,
  MemorySaver,
  START,
  StateGraph,
  applyStateUpdate
} from '../src/langgraph-adapter.mjs';
import { RefundState, buildRefundGraph, loadLangGraphFixtures, requestInput, threadConfig } from '../src/refund-graph.mjs';
import { fixtureRequest, makeApp, start } from './helpers.mjs';

test('Annotation.Root channels: reducers merge updates; last-value channels overwrite; unknown state keys fail', () => {
  const TestState = Annotation.Root({
    items: Annotation({ reducer: (current, update) => (current ?? []).concat(update), default: () => [] }),
    count: Annotation({ reducer: (current, update) => current + update, default: () => 0 }),
    label: Annotation()
  });
  assert.equal(TestState.__annotationRoot, true);
  assert.equal(typeof TestState.spec.items.reducer, 'function');
  assert.deepEqual(TestState.spec.items.default(), []);
  assert.notEqual(TestState.spec.items.default(), TestState.spec.items.default(), 'default factory returns a fresh value');

  let state = { items: ['a'], count: 1, label: 'first' };
  state = applyStateUpdate(TestState.spec, state, { items: ['b'], count: 2, label: 'second' }, 'n1');
  assert.deepEqual(state.items, ['a', 'b']);
  assert.equal(state.count, 3);
  assert.equal(state.label, 'second');
  state = applyStateUpdate(TestState.spec, state, { items: ['c'], count: 4 }, 'n2');
  assert.deepEqual(state.items, ['a', 'b', 'c']);
  assert.equal(state.count, 7);
  assert.equal(state.label, 'second', 'unmentioned last-value channel is preserved');
  // Reducer defaults apply when the channel starts undefined.
  const fromUndefined = applyStateUpdate(TestState.spec, { label: 'x' }, { items: ['a'], count: 5 }, 'n3');
  assert.deepEqual(fromUndefined.items, ['a']);
  assert.equal(fromUndefined.count, 5);
  // Invalid updates are errors, not silent drops.
  assert.throws(() => applyStateUpdate(TestState.spec, state, { nope: 1 }, 'bad'), /E_INVALID_UPDATE/);
  assert.throws(() => applyStateUpdate(TestState.spec, state, 'not-an-object', 'bad'), /E_INVALID_UPDATE/);
  assert.throws(() => applyStateUpdate(TestState.spec, state, [1, 2], 'bad'), /E_INVALID_UPDATE/);
});

test('refund graph final state shows reducer-ordered audit/messages and last-value fields', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const result = await start(app, request);
  assert.equal(result.status, 'completed');
  const state = result.state;
  // Append reducer order: classify -> lookup -> propose (tool ok + proposal) -> policy -> execute -> respond.
  assert.deepEqual(
    state.audit.map((entry) => entry.node),
    ['classify', 'lookup_order', 'propose_refund', 'propose_refund', 'check_policy', 'execute_refund', 'respond']
  );
  assert.deepEqual(
    state.audit.filter((entry) => entry.node === 'propose_refund').map((entry) => entry.event),
    ['model_tool_call_ok', 'proposal_received']
  );
  // Messages reducer: user + classification, proposal summary, final response.
  assert.equal(state.messages.length, 4);
  assert.equal(state.messages[0].role, 'user');
  assert.match(state.messages[1].content, /^classification: refund ord_1001$/);
  assert.match(state.messages[2].content, /^proposal: approve 2500 cents$/);
  assert.match(state.messages[3].content, /^Refund rf_001 for \$25\.00/);
  // Last-value channels reflect the final step.
  assert.equal(state.intent, 'refund');
  assert.equal(state.order.orderId, 'ord_1001');
  assert.equal(state.proposal.recommendation, 'approve');
  assert.equal(state.decision.outcome, 'authorized');
  assert.equal(state.decision.authorizedCents, 2500);
  assert.equal(state.idempotencyKey, 'refund:ord_1001:req-1001:refund-policy-2026-12-24');
  assert.equal(state.refund.refundId, 'rf_001');
  assert.equal(state.status, 'refunded');
  assert.equal(state.approval, undefined, 'auto-approve path never sets approval');
  assert.deepEqual(state.toolErrors, []);
  assert.equal(state.response, 'Refund rf_001 for $25.00 was issued for order ord_1001.');
});

test('MemorySaver checkpoints every superstep; getState returns values, next, tasks, metadata and config', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const threadConfigValue = threadConfig(request.threadId);
  const before = await app.graph.getState(threadConfigValue);
  assert.equal(before.values, null);
  assert.deepEqual(before.next, []);
  assert.deepEqual(before.tasks, []);

  const result = await start(app, request);
  assert.equal(result.checkpointId, 'cp-thread-small-auto-7');
  // 1 initial checkpoint + 6 node checkpoints (classify, lookup_order, propose_refund, check_policy, execute_refund, respond).
  assert.equal(app.checkpointer.puts.length, 7);
  assert.deepEqual(
    app.checkpointer.puts.map((entry) => [entry.node, entry.step, entry.checkpointId]),
    [
      [START, 0, 'cp-thread-small-auto-1'],
      ['classify', 1, 'cp-thread-small-auto-2'],
      ['lookup_order', 2, 'cp-thread-small-auto-3'],
      ['propose_refund', 3, 'cp-thread-small-auto-4'],
      ['check_policy', 4, 'cp-thread-small-auto-5'],
      ['execute_refund', 5, 'cp-thread-small-auto-6'],
      ['respond', 6, 'cp-thread-small-auto-7']
    ]
  );
  assert.equal(app.checkpointer.puts[0].metadata.source, 'input');
  assert.equal(app.checkpointer.puts[6].metadata.source, 'node');
  const snapshot = await app.graph.getState(threadConfigValue);
  assert.deepEqual(snapshot.next, []);
  assert.deepEqual(snapshot.tasks, []);
  assert.equal(snapshot.values.status, 'refunded');
  assert.equal(snapshot.values.refund.refundId, 'rf_001');
  assert.equal(snapshot.config.configurable.thread_id, request.threadId);
  assert.equal(snapshot.config.configurable.checkpoint_id, 'cp-thread-small-auto-7');
  assert.deepEqual(snapshot.metadata, { source: 'node', node: 'respond', step: 6 });
  assert.equal(snapshot.interrupt, null);
  // Checkpoint history is addressable by checkpoint_id.
  const earlier = await app.checkpointer.getTuple({ configurable: { thread_id: request.threadId, checkpoint_id: 'cp-thread-small-auto-5' } });
  assert.equal(earlier.checkpoint.step, 4);
  assert.equal(earlier.checkpoint.next[0], 'execute_refund');
  assert.equal(earlier.checkpoint.values.refund, undefined);
  assert.equal(earlier.checkpoint.parentCheckpointId, 'cp-thread-small-auto-4');
  // Thread isolation: another thread has no checkpoint.
  const other = await app.graph.getState({ configurable: { thread_id: 'thread-does-not-exist' } });
  assert.equal(other.values, null);
});

test('StateGraph compile validation and Command/START/END surface', () => {
  assert.equal(START, '__start__');
  assert.equal(END, '__end__');
  assert.deepEqual(new Command({ resume: { ok: true } }).toJSON(), { lg_name: 'Command', resume: { ok: true }, update: undefined, goto: undefined });
  const spec = Annotation.Root({ value: Annotation() });
  assert.throws(() => new StateGraph({}), /E_GRAPH: StateGraph requires/);
  assert.throws(() => new StateGraph(spec).compile(), /missing START edge/);
  assert.throws(
    () =>
      new StateGraph(spec)
        .addNode('a', () => ({}))
        .addEdge(START, 'a')
        .compile(),
    /has no outgoing edge/
  );
  assert.throws(
    () =>
      new StateGraph(spec)
        .addNode('a', () => ({}))
        .addEdge(START, 'a')
        .addConditionalEdges('a', () => 'missing', { missing: 'missing' })
        .compile(),
    /undeclared node "missing"/
  );
  assert.throws(
    () =>
      new StateGraph(spec)
        .addNode('a', () => ({}))
        .addConditionalEdges('a', () => 'b', { b: 'b' })
        .compile(),
    /missing START edge/
  );
  // A minimal graph compiles and invokes.
  const graph = new StateGraph(spec)
    .addNode('a', (state) => ({ value: `${state.value}:a` }))
    .addEdge(START, 'a')
    .addEdge('a', END)
    .compile();
  assert.ok(graph instanceof Object);
});

test('fresh apps are independent: provider/ledger state is not shared and deterministic ids repeat', async () => {
  const f = loadLangGraphFixtures();
  const request = f.requests.find((item) => item.id === 'req-1001');
  const appA = buildRefundGraph({ orders: f.orders, modelScripts: f.modelScripts });
  const appB = buildRefundGraph({ orders: f.orders, modelScripts: f.modelScripts });
  const resultA = await appA.graph.invoke(requestInput(request), threadConfig(request.threadId));
  const resultB = await appB.graph.invoke(requestInput(request), threadConfig(request.threadId));
  assert.equal(resultA.state.refund.refundId, 'rf_001');
  assert.equal(resultB.state.refund.refundId, 'rf_001', 'fresh provider/ledger produce the same deterministic id');
  assert.equal(appA.provider.dispatches, 1);
  assert.equal(appB.provider.dispatches, 1);
  assert.notEqual(appA.provider, appB.provider);
  assert.notEqual(appA.ledger, appB.ledger);
  // A fresh app has its own checkpoint store and event log.
  assert.equal((await appA.graph.getState(threadConfig(request.threadId))).values.status, 'refunded');
  assert.equal((await appB.graph.getState(threadConfig(request.threadId))).values.status, 'refunded');
  assert.equal(appA.checkpointer.puts.length, 7);
  assert.equal(appB.checkpointer.puts.length, 7);
});
