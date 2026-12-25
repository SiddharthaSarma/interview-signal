import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clonePlan,
  makeWorld,
  newClient,
  deliverInOrder,
  eventsOfType,
  intentByCall,
} from './helpers.mjs';
import { argsHash } from '../src/canonical.mjs';

test('unknown: timeout after commit is reconciled by key; the write is not re-executed', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld({ toolOptions: { behaviors: { call_refund_a: 'commit_then_timeout' } } });
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  assert.equal(result.effects_committed.length, 2);
  const intent = intentByCall(world.store, plan.run_id, 'call_refund_a');
  assert.equal(intent.status, 'COMPLETED');
  assert.equal(intent.reconciled, true);
  assert.equal(intent.reconcile_count, 1);
  assert.equal(intent.retry_count, 0);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'no second execute call');
  assert.equal(world.tool.effectCount(), 2, 'two distinct actions, two effects');
  assert.equal(world.tool.reconcileCalls.length, 1);
  assert.equal(world.tool.reconcileCalls[0].idempotency_key, intent.idempotency_key);
  const types = eventsOfType(world.store, plan.run_id, 'intent.unknown');
  assert.equal(types.length, 1);
  assert.equal(types[0].data.reason, 'timeout_after_commit');
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.retry').length, 0);
  const completed = eventsOfType(world.store, plan.run_id, 'intent.completed');
  const reconciled = completed.find((event) => event.data.intent_id === intent.intent_id);
  assert.equal(reconciled.data.reconciled, true);
  assert.equal(reconciled.data.receipt.effect_id, `effect_${intent.idempotency_key}`);
  assert.equal(result.result, plan.steps.at(-1).text);

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'completed');
  assert.equal(client.intents.get(intent.intent_id).reconciled, true);
  assert.equal(client.intents.get(intent.intent_id).receipt.effect_id, `effect_${intent.idempotency_key}`);
});

test('unknown: timeout before commit retries with the SAME intent and key; exactly one effect commits', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld({
    toolOptions: { behaviors: { call_refund_a: ['timeout_no_commit', 'commit'] } },
  });
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  assert.equal(result.effects_committed.length, 2);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 2, 'one ambiguous attempt + one retry');
  const attempts = world.tool.attempts.filter((attempt) => attempt.call_id === 'call_refund_a');
  assert.equal(attempts[0].idempotency_key, attempts[1].idempotency_key, 'retry reuses the intent key');
  assert.equal(attempts[0].intent_id, attempts[1].intent_id, 'retry reuses the same intent');
  assert.equal(attempts[0].behavior, 'timeout_no_commit');
  assert.equal(attempts[1].behavior, 'commit');
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.persisted').length, 2, 'no new intent minted');
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.retry').length, 1);
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.completed').filter((e) => e.data.reconciled).length, 0);
  const intent = intentByCall(world.store, plan.run_id, 'call_refund_a');
  assert.equal(intent.status, 'COMPLETED');
  assert.equal(intent.retry_count, 1);
  assert.equal(world.tool.effectCount(), 2);
  const effectKeys = world.tool.effectList().map((effect) => effect.idempotency_key);
  assert.equal(new Set(effectKeys).size, 2);
  assert.equal(effectKeys.includes(intent.idempotency_key), true);
  assert.equal(world.tool.reconcileCalls.length, 1);

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  const uiIntent = client.intents.get(intent.intent_id);
  assert.equal(uiIntent.status, 'COMPLETED');
  assert.equal(uiIntent.retries, 1);
  assert.equal(uiIntent.reconciled, false);
  assert.equal(client.status, 'completed');
});

test('unknown but possibly committed: reconcile cannot tell, so the run stops and escalates without retry or new key', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld({
    toolOptions: {
      behaviors: { call_refund_a: 'commit_then_indeterminate' },
      reconcileModes: { call_refund_a: 'indeterminate' },
    },
  });
  const first = world.runner.runToCompletion({ plan });
  assert.equal(first.status, 'reconcile_required');
  assert.equal(first.reason, 'indeterminate_outcome');
  assert.equal(first.unresolved.length, 1);
  assert.equal(first.unresolved[0], 'intent_run_refund_01_call_refund_a');
  assert.equal(first.effects_committed.length, 0, 'no receipt is confirmed while reconcile is indeterminate');
  assert.equal(first.unknown_intents.length, 1);
  assert.equal(first.unknown_intents[0].status, 'UNKNOWN');
  assert.equal(first.unknown_intents[0].effect_may_have_committed, true, 'the external effect may have committed and is reported as unsettled');
  assert.equal(first.unknown_intents[0].idempotency_key, 'idem_run_refund_01_call_refund_a');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'no blind retry of an indeterminate write');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0, 'no further work while an open intent is unsettled');
  assert.equal(world.tool.effectCount(), 1);
  assert.equal(world.store.isTerminal(runId), false, 'no terminal event while escalated');
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'UNKNOWN');
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  const unknown = eventsOfType(world.store, runId, 'intent.unknown');
  assert.equal(unknown.length, 1);
  assert.equal(unknown[0].data.reason, 'connection_reset_after_commit');

  // A second resume while the outcome is still indeterminate must not retry either.
  const second = world.runner.resume({ plan });
  assert.equal(second.status, 'reconcile_required');
  assert.equal(second.unknown_intents.length, 1);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.effectCount(), 1);
  assert.equal(world.tool.reconcileCalls.length, 2);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  assert.equal(world.store.isTerminal(runId), false);

  // A UI that only sees the stream cannot claim completion: terminal is not present.
  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'running');
  assert.equal(client.terminal, false);
  assert.equal(client.intents.get(first.unresolved[0]).status, 'UNKNOWN');
  assert.equal(client.terminalEffects.length, 0);

  // Operator resolution: the by-key lookup becomes available. Resume records the
  // already-committed receipt, does not re-execute, and continues with call B.
  world.tool.setReconcileMode('call_refund_a', null);
  const resolved = world.runner.resume({ plan });
  assert.equal(resolved.status, 'completed');
  assert.equal(resolved.resumed, true);
  assert.equal(resolved.effects_committed.length, 2);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'the committed write was never re-executed');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 1);
  assert.equal(world.tool.effectCount(), 2);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 2, 'only the two intended actions');
  const resolvedIntent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(resolvedIntent.status, 'COMPLETED');
  assert.equal(resolvedIntent.reconciled, true);

  const replay = newClient(world, plan);
  replay.reconnect(world.store);
  assert.equal(replay.status, 'completed');
  assert.equal(replay.intents.get(resolvedIntent.intent_id).reconciled, true);
  assert.deepEqual(replay.terminalEffects.map((effect) => effect.intent_id), [
    resolvedIntent.intent_id,
    'intent_run_refund_01_call_refund_b',
  ]);
});

test('bounded retries: repeated ambiguous non-commits stop at maxAttemptsPerIntent and escalate without effect', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld({
    toolOptions: { behaviors: { call_refund_a: 'timeout_no_commit' } },
    runnerOptions: { maxAttemptsPerIntent: 2 },
  });
  const first = world.runner.runToCompletion({ plan });
  assert.equal(first.status, 'reconcile_required');
  assert.equal(first.reason, 'max_attempts_exhausted');
  assert.equal(first.effects_committed.length, 0);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 2);
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'UNKNOWN');
  assert.equal(world.store.isTerminal(runId), false);

  const second = world.runner.resume({ plan });
  assert.equal(second.status, 'reconcile_required');
  assert.equal(second.reason, 'max_attempts_exhausted');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 2, 'still no third attempt');
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 1);
  assert.equal(world.tool.reconcileCalls.length, 3, 'one reconcile per ambiguous attempt + one on resume');
});

test('definite tool failure is not an unknown: intent closes FAILED, run fails, no retry, no effect', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld({ toolOptions: { behaviors: { call_refund_a: 'hard_error' } } });
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'tool_error');
  assert.equal(result.effects_committed.length, 0);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0, 'no work after a terminal failure');
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.unknown').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  const intent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intent.status, 'FAILED');
  assert.equal(intent.closed_reason, 'tool_error');
  assert.equal(eventsOfType(world.store, runId, 'intent.completed').length, 0);
  const failed = eventsOfType(world.store, runId, 'run.failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].data.error.kind, 'tool_error');
  assert.equal(world.store.isTerminal(runId), true);
  assert.equal(world.store.terminalEvent(runId).type, 'run.failed');

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'failed');
  assert.equal(client.terminal, true);
  assert.equal(client.intents.get(intent.intent_id).status, 'FAILED');
  assert.deepEqual(client.terminalEffects, []);
  // A terminal failed run is not retried by another resume.
  const attemptsBefore = world.tool.attempts.length;
  const again = world.runner.resume({ plan });
  assert.equal(again.status, 'failed');
  assert.equal(again.executed, false);
  assert.equal(world.tool.attempts.length, attemptsBefore);
});

test('claim CAS: only the first PENDING -> SENT claim wins; a duplicate worker cannot execute the same intent', () => {
  const world = makeWorld();
  const runId = 'run_cas_01';
  world.store.ensureRun(runId);
  world.store.append(runId, { type: 'run.started', data: { run_id: runId, task: 'synthetic CAS check' } });
  const args = { payment_id: 'pay_cas_1', amount_cents: 700 };
  const intentId = 'intent_run_cas_01_call_cas';
  world.store.append(runId, {
    type: 'intent.persisted',
    step_id: 'step_run_cas_01_00',
    data: {
      intent_id: intentId,
      call_id: 'call_cas',
      tool: 'issue_refund',
      args,
      args_hash: argsHash(args),
      idempotency_key: 'idem_run_cas_01_call_cas',
      policy_decision: 'PENDING',
    },
  });
  const firstClaim = world.store.claimIntent(runId, intentId);
  assert.ok(firstClaim);
  assert.equal(firstClaim.type, 'intent.sent');
  assert.equal(firstClaim.data.intent_id, intentId);
  const secondClaim = world.store.claimIntent(runId, intentId);
  assert.equal(secondClaim, null, 'second worker loses the CAS');
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 1);
  assert.equal(world.store.claimIntent(runId, 'intent_does_not_exist'), null);
  // After completion the claim still returns null: COMPLETED is never re-claimed.
  world.store.append(runId, {
    type: 'intent.completed',
    step_id: 'step_run_cas_01_00',
    data: {
      intent_id: intentId,
      call_id: 'call_cas',
      receipt: { effect_id: 'effect_idem_run_cas_01_call_cas' },
      reconciled: false,
    },
  });
  assert.equal(world.store.claimIntent(runId, intentId), null);
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 1);
});
