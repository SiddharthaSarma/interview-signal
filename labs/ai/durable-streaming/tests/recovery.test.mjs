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

test('commit-before-checkpoint: external effect committed, crash before completion event; resume reconciles by key', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  // Clean baseline run for comparison.
  const clean = makeWorld();
  const cleanResult = clean.runner.runToCompletion({ plan });
  assert.equal(cleanResult.status, 'completed');

  const world = makeWorld();
  let crashed = false;
  assert.throws(
    () =>
      world.runner.runToCompletion({
        plan,
        hooks: {
          afterExternalCommit: ({ callId }) => {
            if (callId === 'call_refund_a' && !crashed) {
              crashed = true;
              throw new SimulatedCrash('after_external_commit_before_checkpoint');
            }
          },
        },
      }),
    /simulated process crash/,
  );
  assert.equal(world.tool.effectCount(), 1, 'the write is in the external world');
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.attemptsFor('call_refund_b'), 0);
  assert.equal(world.store.isTerminal(runId), false, 'no terminal event was persisted');
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'SENT', 'claimed but no completion event');
  assert.equal(eventsOfType(world.store, runId, 'intent.completed').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'step.completed').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.start').length, 1);
  const crashSeq = world.store.lastSeq(runId);

  // Client stream resume first: reconnecting only backfills the log. It cannot and
  // must not settle the intent or execute anything.
  const streaming = newClient(world, plan);
  deliverInOrder(streaming, world.store);
  assert.equal(streaming.status, 'running');
  assert.equal(streaming.terminal, false);
  assert.equal(streaming.intents.get('intent_run_refund_01_call_refund_a').status, 'SENT');
  assert.equal(streaming.intents.get('intent_run_refund_01_call_refund_a').receipt, null);
  assert.equal(streaming.calls.size, 1);
  assert.deepEqual(streaming.terminalEffects, []);
  const before = streaming.snapshotState();
  const replay = streaming.reconnect(world.store);
  assert.equal(replay.received, 0);
  assert.equal(replay.cursorAfter, crashSeq);
  assert.deepEqual(streaming.snapshotState(), before, 'stream resume changes nothing durable');
  assert.equal(world.store.isTerminal(runId), false, 'client reconnect did not resume the run');
  assert.equal(world.tool.effectCount(), 1, 'client reconnect did not execute a tool');
  assert.equal(eventsOfType(world.store, runId, 'intent.completed').length, 0);

  // Durable run resume: reconcile the SENT intent, record the existing receipt, and
  // continue with the next step; the committed call is never re-executed.
  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.effects_committed.length, 2);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'no second execute for the committed intent');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 1);
  assert.equal(world.tool.effectCount(), 2);
  assert.equal(world.tool.reconcileCalls.length, 1);
  assert.equal(world.tool.reconcileCalls[0].call_id, 'call_refund_a');
  assert.equal(world.tool.reconcileCalls[0].idempotency_key, 'idem_run_refund_01_call_refund_a');
  const intentA = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intentA.status, 'COMPLETED');
  assert.equal(intentA.reconciled, true);
  assert.equal(intentA.receipt.effect_id, `effect_${intentA.idempotency_key}`);
  assert.deepEqual(
    eventsOfType(world.store, runId, 'intent.completed').map((event) => ({
      call: event.data.call_id,
      reconciled: event.data.reconciled,
    })),
    [
      { call: 'call_refund_a', reconciled: true },
      { call: 'call_refund_b', reconciled: false },
    ],
  );
  // Event ordering: reconcile completion of A is recorded before B starts.
  const types = typesOf(world.store, runId);
  const reconciledSeq = eventsOfType(world.store, runId, 'intent.completed').find((e) => e.data.call_id === 'call_refund_a').seq;
  const secondStartSeq = eventsOfType(world.store, runId, 'tool_call.start').find((e) => e.data.call_id === 'call_refund_b').seq;
  assert.ok(reconciledSeq < secondStartSeq, 'A is settled before B begins');
  assert.equal(types.filter((type) => type === 'intent.completed').length, 2);
  assert.equal(types.filter((type) => type === 'step.completed').length, 2);
  // Effect identities/order match the clean baseline: same keys, same receipts.
  assert.deepEqual(
    world.tool.effectList().map((effect) => effect.idempotency_key),
    clean.tool.effectList().map((effect) => effect.idempotency_key),
  );
  assert.deepEqual(
    resumed.effects_committed.map((effect) => effect.receipt.effect_id),
    cleanResult.effects_committed.map((effect) => effect.receipt.effect_id),
  );

  // The client now catches up via replay; it sees the reconciled completion and the
  // terminal event, with no duplicate cards or intents.
  const replay2 = streaming.reconnect(world.store);
  assert.equal(replay2.cursorAtStart, crashSeq);
  assert.equal(replay2.rewound, false);
  assert.equal(replay2.cursorAfter, world.store.lastSeq(runId));
  assert.equal(streaming.status, 'completed');
  assert.equal(streaming.terminal, true);
  assert.equal(streaming.calls.size, 2);
  assert.equal(streaming.intents.size, 2);
  assert.equal(streaming.intents.get(intentA.intent_id).reconciled, true);
  assert.equal(streaming.intents.get(intentA.intent_id).receipt.effect_id, `effect_${intentA.idempotency_key}`);
  assert.equal(streaming.terminalEffects.length, 2);
  assert.equal(streaming.result, plan.steps.at(-1).text);
  assert.equal(streaming.assemblyGaps, 0);
  assert.equal(streaming.integrityErrors, 0);

  // Resuming again is a no-op.
  const attemptsBefore = world.tool.attempts.length;
  const again = world.runner.resume({ plan });
  assert.equal(again.status, 'completed');
  assert.equal(again.executed, false);
  assert.equal(world.tool.attempts.length, attemptsBefore);
});

test('crash after claim but before the external call: resume retries only with the same intent and key', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  let crashed = false;
  assert.throws(
    () =>
      world.runner.runToCompletion({
        plan,
        hooks: {
          afterClaim: ({ callId }) => {
            if (callId === 'call_refund_a' && !crashed) {
              crashed = true;
              throw new SimulatedCrash('after_claim_before_execute');
            }
          },
        },
      }),
    /simulated process crash/,
  );
  assert.equal(world.tool.attempts.length, 0, 'no tool call happened before the crash');
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'SENT');
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 0);
  assert.equal(world.store.isTerminal(runId), false);

  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.effects_committed.length, 2);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'the retry was the first actual execute');
  assert.equal(world.tool.attemptsFor('call_refund_b'), 1);
  assert.equal(world.tool.effectCount(), 2);
  assert.equal(world.tool.reconcileCalls.length, 1);
  const intent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intent.status, 'COMPLETED');
  assert.equal(intent.retry_count, 1);
  assert.equal(intent.reconciled, false);
  assert.equal(eventsOfType(world.store, runId, 'intent.retry').length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 2, 'no new intent was minted for the retry');
  const retry = eventsOfType(world.store, runId, 'intent.retry')[0];
  assert.equal(retry.data.idempotency_key, intent.idempotency_key);
  assert.equal(retry.data.from_status, 'SENT');
  const attempts = world.tool.attempts.filter((attempt) => attempt.call_id === 'call_refund_a');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].idempotency_key, intent.idempotency_key);
});

test('crash after persisting a PENDING intent (before claim): resume claims and executes the stored intent once', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  let crashed = false;
  assert.throws(
    () =>
      world.runner.runToCompletion({
        plan,
        hooks: {
          beforeClaim: ({ callId }) => {
            if (callId === 'call_refund_a' && !crashed) {
              crashed = true;
              throw new SimulatedCrash('after_intent_persisted_before_claim');
            }
          },
        },
      }),
    /simulated process crash/,
  );
  assert.equal(intentByCall(world.store, runId, 'call_refund_a').status, 'PENDING');
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 0);
  assert.equal(world.tool.attempts.length, 0);
  assert.equal(world.tool.effectCount(), 0);
  assert.equal(world.store.isTerminal(runId), false);

  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'completed');
  assert.equal(world.tool.effectCount(), 2);
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1);
  assert.equal(world.tool.attemptsFor('call_refund_b'), 1);
  assert.equal(world.tool.reconcileCalls.length, 0, 'a PENDING intent was never dispatched, so no reconcile query');
  const intent = intentByCall(world.store, runId, 'call_refund_a');
  assert.equal(intent.status, 'COMPLETED');
  assert.equal(intent.retry_count, 0);
  assert.equal(intent.reconciled, false);
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 2, 'one claim per intent (A resumed, B normal)');
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 2);
});

test('reconciliation never invents a new key for an existing intent; a settled intent is skipped on later resumes', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld({ toolOptions: { behaviors: { call_refund_a: 'commit_then_timeout' } } });
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  assert.equal(world.tool.effectCount(), 2);
  const keys = world.tool.effectList().map((effect) => effect.idempotency_key);
  assert.equal(new Set(keys).size, 2);
  assert.equal(keys.filter((key) => key.includes('call_refund_a')).length, 1);
  assert.equal(keys.filter((key) => key.includes('call_refund_b')).length, 1);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 2);
  const reconcileCallsBefore = world.tool.reconcileCalls.length;
  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.executed, false);
  assert.equal(world.tool.reconcileCalls.length, reconcileCallsBefore, 'terminal/COMPLETED intents are not re-queried');
  assert.equal(world.tool.attempts.length, 2);
});
