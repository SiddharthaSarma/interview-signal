import test from 'node:test';
import assert from 'node:assert/strict';
import { Command, MemorySaver } from '../src/langgraph-adapter.mjs';
import { SimulatedCrashError } from '../src/errors.mjs';
import {
  POLICY_VERSION,
  createAuthorizationGrant,
  evaluatePolicy,
  makeIdempotencyKey
} from '../src/policy.mjs';
import {
  FakePaymentProvider,
  RefundLedger
} from '../src/side-effects.mjs';
import { createRefundTools } from '../src/tools.mjs';
import { fixtureRequest, makeApp, requestInput, resumeWith, start, threadConfig } from './helpers.mjs';

class CrashOnceSaver extends MemorySaver {
  constructor(nodeName) {
    super();
    this.crashNode = nodeName;
    this.crashed = false;
  }
  async put(config, checkpoint, metadata = {}, newVersions = {}) {
    if (!this.crashed && metadata?.node === this.crashNode) {
      this.crashed = true;
      throw new SimulatedCrashError(`checkpoint_after_${this.crashNode}`);
    }
    return super.put(config, checkpoint, metadata, newVersions);
  }
}

test('interrupt pauses at approval_gate with a durable checkpoint; no side effect occurs before approval', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1002');
  const started = await start(app, request);
  assert.equal(started.status, 'interrupted');
  assert.equal(started.interrupt.node, 'approval_gate');
  assert.equal(started.interrupt.value.type, 'refund_approval');
  assert.equal(started.interrupt.value.orderId, 'ord_1002');
  assert.equal(started.interrupt.value.amountCents, 18000);
  assert.equal(started.interrupt.value.policyVersion, POLICY_VERSION);
  assert.deepEqual(started.interrupt.value.approvalTriggers, ['amount_over_auto_limit']);
  assert.equal(started.state.status, undefined);
  assert.equal(started.state.approval, undefined);
  assert.equal(started.state.refund, undefined);
  assert.equal(app.provider.dispatches, 0);
  assert.equal(app.provider.refundCount, 0);
  assert.deepEqual(app.ledger.evidence, [], 'no write-ahead intent before approval');
  // Model ran only classify + one proposal call; approval_gate is paused.
  assert.equal(app.model.calls.length, 2);

  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  assert.deepEqual(snapshot.next, ['approval_gate']);
  assert.equal(snapshot.values.status, undefined);
  assert.equal(snapshot.values.decision.outcome, 'authorized');
  assert.equal(snapshot.values.decision.requiresHumanApproval, true);
  assert.equal(snapshot.values.idempotencyKey, 'refund:ord_1002:req-1002:' + POLICY_VERSION);
  assert.equal(snapshot.tasks.length, 1);
  assert.equal(snapshot.tasks[0].name, 'approval_gate');
  assert.equal(snapshot.tasks[0].interrupts[0].value.amountCents, 18000);
  assert.equal(snapshot.interrupt.node, 'approval_gate');
  assert.equal(snapshot.metadata.source, 'interrupt');
  assert.equal(snapshot.metadata.node, 'approval_gate');
  assert.equal(snapshot.config.configurable.checkpoint_id, 'cp-thread-high-conf-high-6');

  // Durable log captures the interrupt and checkpoint; ephemeral custom event is stream-only (not here).
  const durableTypes = app.eventLog.typesFor(started.runId);
  assert.ok(durableTypes.includes('interrupt'));
  assert.ok(durableTypes.includes('checkpoint_saved'));
  const interruptEvent = app.eventLog.forRun(started.runId).find((event) => event.type === 'interrupt');
  assert.equal(interruptEvent.node, 'approval_gate');
  assert.equal(interruptEvent.data.interrupt.amountCents, 18000);
  assert.ok(!durableTypes.includes('run_completed'));
  assert.ok(!durableTypes.includes('node_finished') || app.eventLog.forRun(started.runId).filter((event) => event.type === 'node_finished').every((event) => event.node !== 'approval_gate'), 'interrupted node has no node_finished');
});

test('interrupt resume re-runs only approval_gate; approve writes once, deny/invalid never write', async () => {
  // Approve path: upstream nodes are checkpointed, so no re-classification/re-proposal, no new model calls.
  const approved = makeApp();
  const reqApprove = approved.fixtures.requests.find((item) => item.id === 'req-1002');
  const paused = await start(approved.app, reqApprove);
  assert.equal(paused.status, 'interrupted');
  assert.equal(approved.app.model.calls.length, 2);
  const callsBefore = approved.app.model.calls.length;
  const afterApprove = await resumeWith(approved.app, reqApprove, approved.fixtures.approvals.approve_1002);
  assert.equal(afterApprove.status, 'completed');
  assert.equal(afterApprove.state.status, 'refunded');
  assert.equal(afterApprove.state.refund.refundId, 'rf_001');
  assert.equal(afterApprove.state.refund.amountCents, 18000);
  assert.equal(approved.app.model.calls.length, callsBefore, 'resume did not re-run upstream model nodes');
  assert.equal(approved.app.provider.dispatches, 1);
  assert.deepEqual(approved.app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed']);
  const types = approved.app.eventLog.typesFor(paused.runId);
  assert.ok(types.includes('run_resumed'));
  assert.ok(types.includes('run_completed'));
  const runResumed = approved.app.eventLog.forRun(paused.runId).find((event) => event.type === 'run_resumed');
  assert.equal(runResumed.data.mode, 'interrupt');
  assert.equal(runResumed.node, 'approval_gate');
  // approval_gate audit: approval_received then execute_refund committed, exactly once.
  assert.equal(afterApprove.state.audit.filter((entry) => entry.node === 'approval_gate' && entry.event === 'approval_received').length, 1);
  assert.equal(afterApprove.state.audit.filter((entry) => entry.node === 'execute_refund' && entry.event === 'refund_committed').length, 1);
});

test('duplicate resume after completion is idempotent: no new events, no second write', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const first = await start(app, request);
  assert.equal(first.status, 'completed');
  const eventCount = app.eventLog.size;
  const putsBefore = app.checkpointer.puts.length;
  const second = await app.graph.invoke(null, threadConfig(request.threadId));
  assert.equal(second.status, 'completed');
  assert.equal(second.duplicateResume, true);
  assert.equal(second.state.refund.refundId, 'rf_001');
  assert.equal(app.eventLog.size, eventCount, 'duplicate resume appends no durable events');
  assert.equal(app.checkpointer.puts.length, putsBefore, 'duplicate resume writes no checkpoints');
  assert.equal(app.provider.dispatches, 1);
  const third = await app.graph.resume(request.threadId);
  assert.equal(third.duplicateResume, true);
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.ledger.evidence.filter((entry) => entry.type === 'idempotent_replay').length, 0, 'duplicate resume did not even reach the write tool');
});

test('Command resume contract: no checkpoint, no pending interrupt, and interrupted-without-Command errors are explicit', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1002');
  // No checkpoint on this thread.
  await assert.rejects(
    () => app.graph.invoke(new Command({ resume: fixtures.approvals.approve_1002 }), threadConfig('thread-unknown')),
    /E_NO_CHECKPOINT/
  );
  // Command on a completed (non-interrupted) thread.
  const done = await start(app, fixtures.requests.find((item) => item.id === 'req-1001'));
  assert.equal(done.status, 'completed');
  await assert.rejects(
    () => app.graph.invoke(new Command({ resume: fixtures.approvals.approve_1002 }), threadConfig('thread-small-auto')),
    (error) => error.code === 'E_NO_PENDING_INTERRUPT'
  );
  // Resuming an interrupted thread with null input (no Command) is refused; resume(threadId) too.
  const paused = await start(app, request);
  assert.equal(paused.status, 'interrupted');
  await assert.rejects(() => app.graph.invoke(null, threadConfig(request.threadId)), /E_PENDING_INTERRUPT/);
  await assert.rejects(() => app.graph.resume(request.threadId), /E_PENDING_INTERRUPT/);
  // Unsupported Command fields are explicit errors (the adapter supports resume only).
  await assert.rejects(
    () => app.graph.invoke(new Command({ resume: fixtures.approvals.approve_1002, goto: 'respond' }), threadConfig(request.threadId)),
    /E_UNSUPPORTED_COMMAND/
  );
  // Only the completed req-1001 run dispatched; the interrupted req-1002 never wrote.
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.equal(app.ledger.evidence.length, 3);
});

test('crash after the side effect commits but before the checkpoint: resume replays idempotently without a second dispatch', async () => {
  const fixtures = fixtureRequest('req-1001').fixtures;
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  const saver = new CrashOnceSaver('execute_refund');
  const app = makeApp({ checkpointer: saver }).app;
  const invokePromise = app.graph.invoke(requestInput(request), threadConfig(request.threadId));
  await assert.rejects(() => invokePromise, (error) => error instanceof SimulatedCrashError && error.point === 'checkpoint_after_execute_refund');
  // Side effect committed in the ledger/provider, checkpoint still points at execute_refund.
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed']);
  assert.deepEqual(app.ledger.refunds.size, 1);
  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  assert.deepEqual(snapshot.next, ['execute_refund']);
  assert.equal(snapshot.values.refund, undefined, 'checkpoint does not yet contain the refund');
  assert.equal(snapshot.values.idempotencyKey, 'refund:ord_1001:req-1001:' + POLICY_VERSION);
  assert.equal(snapshot.values.decision.outcome, 'authorized');
  const crashEvents = app.eventLog.forRun('run-thread-small-auto-1');
  assert.equal(crashEvents[crashEvents.length - 1].type, 'run_crashed');
  assert.equal(crashEvents[crashEvents.length - 1].node, 'execute_refund');
  assert.ok(crashEvents.some((event) => event.type === 'node_started' && event.node === 'execute_refund'));
  assert.ok(!crashEvents.some((event) => event.type === 'node_finished' && event.node === 'execute_refund'));
  // The model is not re-invoked on resume: classify + 2 proposal turns = 3 calls.
  assert.equal(app.model.calls.length, 3);

  const resumed = await app.graph.resume(request.threadId);
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.state.status, 'refunded');
  assert.equal(resumed.state.refund.refundId, 'rf_001');
  assert.equal(resumed.state.response, 'Refund rf_001 for $25.00 was issued for order ord_1001.');
  // No second provider dispatch, no second ledger commit; replay is recorded.
  assert.equal(app.provider.dispatches, 1, 'provider dispatch count stays 1');
  assert.equal(app.provider.refundCount, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed', 'idempotent_replay']);
  const executeAudit = resumed.state.audit.filter((entry) => entry.node === 'execute_refund');
  assert.equal(executeAudit.length, 1);
  assert.equal(executeAudit[0].event, 'refund_replayed');
  assert.equal(executeAudit[0].refundId, 'rf_001');
  assert.equal(app.model.calls.length, 3, 'resume did not re-run upstream model nodes');
  const tail = app.eventLog.typesFor(resumed.runId).slice(-8);
  assert.ok(tail.includes('run_resumed'));
  assert.ok(tail.includes('run_completed'));
  assert.equal(app.eventLog.forRun(resumed.runId).filter((event) => event.type === 'run_resumed').length, 1);
  // A further duplicate resume remains a no-op.
  const dup = await app.graph.invoke(null, threadConfig(request.threadId));
  assert.equal(dup.duplicateResume, true);
  assert.equal(app.provider.dispatches, 1);
});

test('ledger crash AFTER provider commit (unknown outcome): resume reconciles by idempotency key, one dispatch', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  app.ledger.crashAt = { point: 'after_provider_commit' };
  await assert.rejects(() => start(app, request), (error) => error instanceof SimulatedCrashError && error.point === 'after_provider_commit');
  // Provider committed the external side effect; the ledger still has only the pending intent.
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch']);
  assert.equal(app.ledger.refunds.size, 0);
  assert.equal(app.ledger.intents.get('refund:ord_1001:req-1001:' + POLICY_VERSION).status, 'pending');
  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  assert.deepEqual(snapshot.next, ['execute_refund']);
  assert.equal(snapshot.values.refund, undefined);
  const crashEvent = app.eventLog.forRun('run-thread-small-auto-1').at(-1);
  assert.equal(crashEvent.type, 'run_crashed');
  assert.equal(crashEvent.node, 'execute_refund');
  assert.equal(crashEvent.data.reason, 'after_provider_commit');

  const resumed = await app.graph.resume(request.threadId);
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.state.status, 'refunded');
  assert.equal(resumed.state.refund.refundId, 'rf_001');
  // Provider was reconciled (looked up by key), not dispatched again.
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.equal(app.provider.lookups, 2, 'one lookup before the crash, one during reconciliation');
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'intent_reused', 'reconciled_from_provider']);
  assert.equal(app.ledger.refunds.size, 1);
  assert.equal(app.ledger.intents.get('refund:ord_1001:req-1001:' + POLICY_VERSION).status, 'committed');
  const executeAudit = resumed.state.audit.filter((entry) => entry.node === 'execute_refund');
  assert.equal(executeAudit.length, 1);
  assert.equal(executeAudit[0].event, 'refund_reconciled');
  assert.equal(executeAudit[0].reconciled, true);
  // A retry after reconciliation is a pure ledger replay (no provider lookup or dispatch).
  const again = await app.graph.resume(request.threadId);
  assert.equal(again.duplicateResume, true);
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.lookups, 2);
});

test('ledger crash AFTER intent (before any provider call): resume reuses the intent and dispatches once', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1001');
  app.ledger.crashAt = { point: 'after_intent' };
  await assert.rejects(() => start(app, request), (error) => error instanceof SimulatedCrashError && error.point === 'after_intent');
  assert.equal(app.provider.dispatches, 0);
  assert.equal(app.provider.refundCount, 0);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded']);
  assert.equal(app.ledger.intents.size, 1);
  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  assert.deepEqual(snapshot.next, ['execute_refund']);
  // Resume: pending intent is reused, provider lookup finds nothing, one dispatch happens.
  const resumed = await app.graph.resume(request.threadId);
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.state.refund.refundId, 'rf_001');
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'intent_reused', 'dispatch', 'committed']);
  assert.equal(resumed.state.audit.filter((entry) => entry.node === 'execute_refund' && entry.event === 'refund_committed').length, 1);
});

test('direct idempotent write: the same grant/key commits once and replays; conflicting intent is refused', async () => {
  const fixtures = fixtureRequest('req-1001').fixtures;
  const provider = new FakePaymentProvider();
  const ledger = new RefundLedger();
  const { issue_refund: writeTool } = createRefundTools({ orders: fixtures.orders });
  const req = { requestId: 'req-direct', userId: 'user-1', message: 'x', modelScript: 'x', orderId: 'ord_1006', reason: 'damaged' };
  const ord = { ...fixtures.orders.ord_1006, riskFlags: [] };
  const key = makeIdempotencyKey({ orderId: 'ord_1006', requestId: 'req-direct' });
  const decision = evaluatePolicy({ order: ord, request: req, proposal: { recommendation: 'approve', refundCents: 2500, rationale: 'x', selfReportedConfidence: 0.9 } });
  const grant = createAuthorizationGrant({ decision, request: req, order: ord, idempotencyKey: key });
  const args = { orderId: 'ord_1006', amountCents: 2500, idempotencyKey: key };
  const first = await writeTool.run(args, { grant, ledger, provider });
  const second = await writeTool.run(args, { grant, ledger, provider });
  assert.equal(first.refundId, 'rf_001');
  assert.equal(second.refundId, 'rf_001');
  assert.equal(second.replayed, true);
  assert.equal(provider.dispatches, 1);
  assert.equal(provider.refundCount, 1);
  assert.deepEqual(ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed', 'idempotent_replay']);
  // A conflicting write under the same key (different amount) is refused before dispatch.
  const conflictLedger = new RefundLedger();
  conflictLedger.intents.set(key, { idempotencyKey: key, orderId: 'ord_1006', amountCents: 1, policyVersion: POLICY_VERSION, status: 'pending' });
  const conflictProvider = new FakePaymentProvider();
  await assert.rejects(
    () => writeTool.run(args, { grant, ledger: conflictLedger, provider: conflictProvider }),
    (error) => error.code === 'E_IDEMPOTENCY_CONFLICT'
  );
  assert.equal(conflictProvider.dispatches, 0);
  // The write tool validates its typed args before touching the ledger/provider.
  await assert.rejects(
    () => writeTool.run({ orderId: 'ord_1006', amountCents: '2500', idempotencyKey: key }, { grant, ledger: new RefundLedger(), provider: new FakePaymentProvider() }),
    (error) => error.code === 'E_TOOL_ARGS'
  );
});

test('cancellation: aborted resume does not consume approval or move money; a later resume still works', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1002');
  const paused = await start(app, request);
  assert.equal(paused.status, 'interrupted');
  const controller = new AbortController();
  controller.abort();
  const cancelled = await resumeWith(app, request, fixtures.approvals.approve_1002, { signal: controller.signal });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.state.refund, undefined);
  assert.equal(app.provider.dispatches, 0);
  assert.equal(app.ledger.evidence.length, 0);
  assert.ok(app.eventLog.typesFor(paused.runId).includes('run_cancelled'));
  // Checkpoint remains interrupted: the run can still be resumed with approval.
  const snapshot = await app.graph.getState(threadConfig(request.threadId));
  assert.deepEqual(snapshot.next, ['approval_gate']);
  assert.equal(snapshot.tasks[0].interrupts[0].value.amountCents, 18000);
  const resumed = await resumeWith(app, request, fixtures.approvals.approve_1002);
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.state.status, 'refunded');
  assert.equal(app.provider.dispatches, 1);
  assert.equal(resumed.state.refund.refundId, 'rf_001');
  // Pre-aborted new run: cancelled before the first node, no write.
  const pre = new AbortController();
  pre.abort();
  const fresh = makeApp();
  const reqFresh = fresh.fixtures.requests.find((item) => item.id === 'req-1001');
  const cancelledFresh = await fresh.app.graph.invoke(requestInput(reqFresh), threadConfig(reqFresh.threadId, { signal: pre.signal }));
  assert.equal(cancelledFresh.status, 'cancelled');
  assert.equal(fresh.app.provider.dispatches, 0);
  assert.equal(fresh.app.ledger.evidence.length, 0);
  assert.equal(fresh.app.eventLog.typesFor(cancelledFresh.runId).at(-1), 'run_cancelled');
  assert.ok(!fresh.app.eventLog.typesFor(cancelledFresh.runId).includes('run_completed'));
});
