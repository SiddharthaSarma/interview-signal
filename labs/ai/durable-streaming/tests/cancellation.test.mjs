import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clonePlan,
  makeWorld,
  newClient,
  deliverInOrder,
  eventsOfType,
  intentByCall,
  typesOf,
} from './helpers.mjs';
import { SimulatedCrash } from '../src/durable-run.mjs';

test('cancel before the claim linearizes as no effect: intent closes CANCELLED, no execute call, later steps skipped', () => {
  const plan = clonePlan('cancel_before_claim');
  const runId = plan.run_id;
  const world = makeWorld();
  const result = world.runner.runToCompletion({
    plan,
    hooks: {
      beforeClaim: ({ runner, runId: id, callId }) => {
        if (callId === 'call_cancel_refund') {
          runner.requestCancel(id, { reason: 'user_cancel_before_dispatch' });
        }
      },
    },
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.reason, 'cancelled_before_dispatch');
  assert.deepEqual(result.effects_committed, []);
  assert.equal(world.tool.attempts.length, 0, 'no tool was executed');
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(world.tool.reconcileCalls.length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 0, 'never claimed PENDING -> SENT');
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.completed').length, 0);
  const closed = eventsOfType(world.store, runId, 'intent.closed');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].data.status, 'CANCELLED');
  assert.equal(closed[0].data.reason, 'cancelled_before_dispatch');
  const intent = intentByCall(world.store, runId, 'call_cancel_refund');
  assert.equal(intent.status, 'CANCELLED');
  assert.equal(intent.receipt, null);
  // The second call and final step never started; only one step.started exists.
  assert.equal(eventsOfType(world.store, runId, 'step.started').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.start').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').filter((e) => e.data.call_id === 'call_cancel_note').length, 0);
  const terminal = world.store.terminalEvent(runId);
  assert.equal(terminal.type, 'run.cancelled');
  assert.equal(terminal.data.reason, 'cancelled_before_dispatch');
  assert.deepEqual(terminal.data.effects_committed, []);
  assert.equal(terminal.data.effect_may_have_committed, undefined, 'nothing in flight at a pre-claim cancel');

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'cancelled');
  assert.equal(client.cancelRequested, true);
  assert.equal(client.intents.get(intent.intent_id).status, 'CANCELLED');
  assert.deepEqual(client.terminalEffects, []);
  assert.equal(client.calls.has('call_cancel_refund'), true, 'assembled proposal stays visible as cancelled context');
  assert.equal(client.calls.has('call_cancel_note'), false);
});

test('cancel after the claim is too late to prevent the effect: it completes, is recorded, and stops further work', () => {
  const plan = clonePlan('cancel_before_claim');
  const runId = plan.run_id;
  const world = makeWorld();
  const result = world.runner.runToCompletion({
    plan,
    hooks: {
      afterClaim: ({ runner, runId: id, callId }) => {
        if (callId === 'call_cancel_refund') {
          runner.requestCancel(id, { reason: 'user_cancel_while_inflight' });
        }
      },
    },
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.reason, 'cancelled_after_dispatch');
  assert.equal(result.effects_committed.length, 1);
  assert.equal(result.effects_committed[0].call_id, 'call_cancel_refund');
  assert.equal(world.tool.attemptsFor('call_cancel_refund'), 1);
  assert.equal(world.tool.attemptsFor('call_cancel_note'), 0, 'second call never executed');
  assert.equal(world.tool.effectCount(), 1);
  assert.equal(world.tool.reconcileCalls.length, 0, 'the outcome was never ambiguous');
  const intent = intentByCall(world.store, runId, 'call_cancel_refund');
  assert.equal(intent.status, 'COMPLETED', 'the claimed write is not rewritten as cancelled');
  assert.equal(intent.receipt.effect_id, `effect_${intent.idempotency_key}`);
  assert.equal(eventsOfType(world.store, runId, 'intent.closed').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.start').length, 1);
  // Ordering: the cancel request is observed after the claim and before completion is recorded.
  const ordered = typesOf(world.store, runId).filter((type) =>
    ['intent.sent', 'cancel.requested', 'intent.completed', 'step.completed', 'run.cancelled'].includes(type),
  );
  assert.deepEqual(ordered, [
    'intent.sent',
    'cancel.requested',
    'intent.completed',
    'step.completed',
    'run.cancelled',
  ]);
  const terminal = world.store.terminalEvent(runId);
  assert.deepEqual(
    terminal.data.effects_committed.map((effect) => effect.call_id),
    ['call_cancel_refund'],
  );
  assert.equal(world.store.isTerminal(runId), true);
  // A resumed worker sees the terminal and does not execute the second call.
  const again = world.runner.resume({ plan });
  assert.equal(again.status, 'cancelled');
  assert.equal(again.executed, false);
  assert.equal(world.tool.attemptsFor('call_cancel_note'), 0);
  assert.equal(world.tool.effectCount(), 1);

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'cancelled');
  assert.equal(client.cancelRequested, true);
  assert.equal(client.intents.get(intent.intent_id).status, 'COMPLETED');
  assert.equal(client.intents.get(intent.intent_id).receipt.effect_id, intent.receipt.effect_id);
  assert.equal(client.terminalEffects.length, 1);
  assert.equal(client.calls.has('call_cancel_note'), false);
  assert.equal(client.result, null);
});

test('cancellation across recovery: effect committed before crash, cancel persisted, resume reconciles then cancels', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  let crashInjected = false;
  assert.throws(
    () =>
      world.runner.runToCompletion({
        plan,
        hooks: {
          afterExternalCommit: ({ runner, runId: id, callId }) => {
            if (callId === 'call_refund_a' && !crashInjected) {
              crashInjected = true;
              // The cancel request is appended durably after the claim and after the
              // external effect, but before the completion event/checkpoint.
              runner.requestCancel(id, { reason: 'user_cancel_during_crash_window' });
              throw new SimulatedCrash('after_external_commit_before_checkpoint');
            }
          },
        },
      }),
    /simulated process crash/,
  );
  assert.equal(world.tool.effectCount(), 1, 'external effect committed before the crash');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0);
  assert.equal(world.store.isTerminal(runId), false);
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'SENT');
  assert.equal(eventsOfType(world.store, runId, 'intent.completed').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'cancel.requested').length, 1);
  assert.equal(world.store.cancelRequested(runId), true);

  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'cancelled');
  assert.equal(resumed.reason, 'cancelled_before_step');
  assert.equal(resumed.effects_committed.length, 1);
  assert.equal(resumed.effects_committed[0].call_id, 'call_refund_a');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'reconciled by key, never re-executed');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0, 'cancelled run does not start the next step');
  assert.equal(world.tool.effectCount(), 1);
  assert.equal(world.tool.reconcileCalls.length, 1);
  const intent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intent.status, 'COMPLETED');
  assert.equal(intent.reconciled, true);
  assert.equal(eventsOfType(world.store, runId, 'step.completed').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(world.store.isTerminal(runId), true);
  const terminal = world.store.terminalEvent(runId);
  assert.equal(terminal.type, 'run.cancelled');
  assert.deepEqual(
    terminal.data.effects_committed.map((effect) => effect.call_id),
    ['call_refund_a'],
  );

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'cancelled');
  assert.equal(client.terminal, true);
  assert.equal(client.intents.get(intent.intent_id).status, 'COMPLETED');
  assert.equal(client.intents.get(intent.intent_id).reconciled, true);
  assert.equal(client.terminalEffects.length, 1);
  assert.equal(client.calls.size, 1, 'no UI card for the unstarted second call');
});

test('cancel observed while an intent is UNKNOWN and not committed: no retry, close CANCELLED, no effect', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld({
    toolOptions: {
      behaviors: { call_refund_a: 'timeout_no_commit' },
      reconcileModes: { call_refund_a: 'indeterminate' },
    },
  });
  const first = world.runner.runToCompletion({ plan });
  assert.equal(first.status, 'reconcile_required');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'UNKNOWN');
  const cancel = world.runner.requestCancel(runId, { reason: 'operator_cancel' });
  assert.equal(cancel.requested, true);
  // By-key lookup becomes available and confirms no effect committed. Because a
  // cancellation is now persisted, the harness closes the intent instead of retrying.
  world.tool.setReconcileMode('call_refund_a', null);
  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'cancelled');
  assert.equal(resumed.reason, 'cancelled_before_step');
  assert.equal(resumed.effects_committed.length, 0);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'no retry after cancellation');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0);
  assert.equal(world.tool.effectCount(), 0);
  const intent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intent.status, 'CANCELLED');
  assert.equal(intent.closed_reason, 'cancelled_before_retry');
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'step.completed')[0].data.outcome, 'cancelled');
  const terminal = world.store.terminalEvent(runId);
  assert.equal(terminal.type, 'run.cancelled');
  assert.deepEqual(terminal.data.effects_committed, []);
});

test('cancellation is idempotent before terminal and ignored after terminal; no event is appended after terminal', () => {
  const plan = clonePlan('cancel_before_claim');
  const runId = plan.run_id;
  const world = makeWorld();
  const calls = [];
  const result = world.runner.runToCompletion({
    plan,
    hooks: {
      beforeClaim: ({ runner, runId: id, callId }) => {
        if (callId !== 'call_cancel_refund') return;
        calls.push(runner.requestCancel(id, { reason: 'first_cancel' }));
        calls.push(runner.requestCancel(id, { reason: 'duplicate_cancel' }));
      },
    },
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].requested, true);
  assert.equal(calls[1].requested, false);
  assert.equal(calls[1].reason, 'already_requested');
  assert.equal(eventsOfType(world.store, runId, 'cancel.requested').length, 1, 'duplicate cancel is a no-op');

  // Cancelling after a terminal event is ignored and appends nothing.
  const afterTerminal = world.runner.requestCancel(runId, { reason: 'too_late' });
  assert.equal(afterTerminal.requested, false);
  assert.equal(afterTerminal.reason, 'terminal');
  assert.equal(eventsOfType(world.store, runId, 'cancel.requested').length, 1);
  const seqBefore = world.store.lastSeq(runId);
  const again = world.runner.resume({ plan });
  assert.equal(again.status, 'cancelled');
  assert.equal(world.store.lastSeq(runId), seqBefore);
  assert.equal(world.tool.attempts.length, 0);
});

test('cancel requested between steps via afterExternalCommit stops the run after the committed effect', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  const result = world.runner.runToCompletion({
    plan,
    hooks: {
      afterExternalCommit: ({ runner, runId: id, callId }) => {
        if (callId === 'call_refund_a') runner.requestCancel(id, { reason: 'cancel_after_first_effect' });
      },
    },
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.reason, 'cancelled_after_dispatch');
  assert.equal(result.effects_committed.length, 1);
  assert.equal(result.effects_committed[0].call_id, 'call_refund_a');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0);
  assert.equal(world.tool.effectCount(), 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.start').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'step.started').length, 1);
  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.status, 'cancelled');
  assert.equal(client.terminalEffects.length, 1);
  assert.equal(client.intents.size, 1);
  assert.equal(client.calls.size, 1);
});
