import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePlan, makeWorld, newClient, deliverInOrder, eventsOfType, typesOf } from './helpers.mjs';
import { StreamClient } from '../src/stream-client.mjs';
import { FakeTool } from '../src/fake-executor.mjs';
import { argsHash } from '../src/canonical.mjs';
import { EventStore } from '../src/event-store.mjs';
import { DurableRunner } from '../src/durable-run.mjs';
import { SimClock } from '../src/clock.mjs';

test('duplicate live delivery: same event twice is applied once; duplicate start does not add a second tool card', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld();
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  const events = world.store.all(plan.run_id);
  const client = newClient(world, plan);
  let delivered = 0;
  for (const event of events) {
    client.applyEvent(event);
    client.applyEvent(event); // network retry / at-least-once delivery
    delivered += 2;
  }
  assert.equal(delivered, events.length * 2);
  assert.equal(client.appliedCount, events.length);
  assert.equal(client.duplicates, events.length);
  assert.equal(client.calls.size, 2, 'one card per call_id');
  assert.equal(client.intents.size, 2, 'one intent per call_id');
  assert.equal(client.status, 'completed');
  assert.equal(client.terminal, true);
  assert.deepEqual(
    client.calls.get('call_refund_a').args,
    plan.steps[0].args,
    'assembled args render once and are not duplicated by duplicate fragments',
  );
  const refClient = newClient(world, plan);
  for (const event of events) refClient.applyEvent(event);
  assert.deepEqual(client.snapshotState(), refClient.snapshotState());
});

test('duplicate delivery to the executor is deduped by idempotency key: one effect, same receipt', () => {
  const clock = new SimClock();
  const tool = new FakeTool({ clock: () => clock.now() });
  const intent = {
    intent_id: 'intent_dup_1',
    call_id: 'call_dup_1',
    idempotency_key: 'idem_dup_1',
    tool: 'issue_refund',
    args_hash: argsHash({ amount_cents: 100, payment_id: 'pay_x' }),
    args: { amount_cents: 100, payment_id: 'pay_x' },
  };
  const first = tool.execute(intent);
  const second = tool.execute(intent);
  assert.deepEqual(second, first, 'retry returns the original receipt');
  assert.equal(tool.effectCount(), 1, 'external effect happened once');
  assert.equal(tool.attempts.length, 2, 'executor saw both deliveries');
  assert.equal(tool.dedupeHits, 1);
});

test('genuinely separate actions keep separate intent keys even with identical args (one intent per action)', () => {
  const clock = new SimClock();
  const tool = new FakeTool({ clock: () => clock.now() });
  const args = { amount_cents: 500, payment_id: 'pay_same' };
  const firstIntent = {
    intent_id: 'intent_action_1',
    call_id: 'call_action_1',
    idempotency_key: 'idem_action_1',
    tool: 'issue_refund',
    args_hash: argsHash(args),
    args,
  };
  const secondIntent = {
    intent_id: 'intent_action_2',
    call_id: 'call_action_2',
    idempotency_key: 'idem_action_2',
    tool: 'issue_refund',
    args_hash: argsHash(args),
    args,
  };
  const r1 = tool.execute(firstIntent);
  const r2 = tool.execute(secondIntent);
  assert.notEqual(r1.effect_id, r2.effect_id);
  assert.equal(tool.effectCount(), 2, 'two authorized actions mean two effects');
  assert.equal(r1.args_hash, r2.args_hash, 'same args, different action identity');
});

test('resuming an already-completed run is a no-op: no execute call, no new event, no second effect', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld();
  const first = world.runner.runToCompletion({ plan });
  assert.equal(first.status, 'completed');
  const effectsAfterFirst = world.tool.effectCount();
  const attemptsAfterFirst = world.tool.attempts.length;
  const seqAfterFirst = world.store.lastSeq(plan.run_id);
  const second = world.runner.resume({ plan });
  assert.equal(second.status, 'completed');
  assert.equal(second.resumed, true);
  assert.equal(second.executed, false);
  assert.equal(world.tool.effectCount(), effectsAfterFirst);
  assert.equal(world.tool.attempts.length, attemptsAfterFirst);
  assert.equal(world.store.lastSeq(plan.run_id), seqAfterFirst, 'no duplicate terminal events');
});

test('a duplicate resume after a crash is idempotent: the reconciled receipt is replayed, not re-executed', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld();
  let crashed = false;
  const crashOnce = {
    afterExternalCommit: ({ callId }) => {
      if (callId === 'call_refund_a' && !crashed) {
        crashed = true;
        throw new Error('simulated crash after external commit');
      }
    },
  };
  assert.throws(() => world.runner.runToCompletion({ plan, hooks: crashOnce }), /simulated crash/);
  assert.equal(world.tool.effectCount(), 1, 'external effect committed before crash');
  const resumed = world.runner.resume({ plan });
  assert.equal(resumed.status, 'completed');
  const effectsAfterResume = world.tool.effectCount();
  const attemptsAfterResume = world.tool.attempts.length;
  const seqAfterResume = world.store.lastSeq(plan.run_id);
  const resumedAgain = world.runner.resume({ plan });
  assert.equal(resumedAgain.status, 'completed');
  assert.equal(resumedAgain.executed, false);
  assert.equal(world.tool.effectCount(), effectsAfterResume);
  assert.equal(world.tool.attempts.length, attemptsAfterResume);
  assert.equal(world.store.lastSeq(plan.run_id), seqAfterResume);
  assert.equal(effectsAfterResume, 2, 'only the two distinct actions committed');
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.completed').length, 2);
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.completed').filter((e) => e.data.reconciled).length, 1);
});

test('event store assigns monotonic seq, opaque event IDs, and rejects invalid cursor reads', () => {
  const clock = new SimClock();
  const store = new EventStore({ clock: () => clock.now() });
  store.ensureRun('run_seq');
  const ids = new Set();
  for (let i = 0; i < 5; i += 1) {
    clock.advance(10);
    const event = store.append('run_seq', { type: 'note', data: { i } });
    assert.equal(event.seq, i + 1);
    assert.equal(ids.has(event.event_id), false);
    ids.add(event.event_id);
    assert.equal(event.run_id, 'run_seq');
    assert.equal(event.ts, clock.now());
  }
  assert.equal(store.lastSeq('run_seq'), 5);
  assert.deepEqual(store.readSince('run_seq', 2, { limit: 2 }).events.map((e) => e.seq), [3, 4]);
  assert.equal(store.readSince('run_seq', 2, { limit: 2 }).hasMore, true);
  assert.deepEqual(store.readSince('run_seq', 4).events.map((e) => e.seq), [5]);
  assert.equal(store.readSince('run_seq', 5).events.length, 0);
  assert.throws(() => store.readSince('run_seq', 6), /ahead of log/);
  assert.throws(() => store.readSince('run_seq', -1), /invalid cursor/);
  assert.throws(() => store.readSince('run_seq', 0, { limit: 0 }), /positive integer/);
  assert.throws(() => store.readSince('missing_run', 0), /unknown_run/);
});

test('a cursor positioned inside a fragmented call rewinds to the call start; a complete call does not rewind', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(plan.run_id);
  const start = events.find((event) => event.type === 'tool_call.start');
  const assembled = events.find((event) => event.type === 'tool_call.assembled');
  const firstFragment = events.find((event) => event.type === 'tool_call.args_delta');
  const secondFragment = events.filter((event) => event.type === 'tool_call.args_delta')[1];
  // Cursor on the first fragment: unit is incomplete -> replay rewinds to tool_call.start.
  const midPlan = world.store.planReplay(plan.run_id, firstFragment.seq);
  assert.equal(midPlan.rewound, true);
  assert.equal(midPlan.startSeq, start.seq);
  // Cursor on the second fragment: still inside the same unit -> same rewind.
  const mid2 = world.store.planReplay(plan.run_id, secondFragment.seq);
  assert.equal(mid2.rewound, true);
  assert.equal(mid2.startSeq, start.seq);
  // Cursor on the assembled event: the unit is complete -> no rewind.
  const afterUnit = world.store.planReplay(plan.run_id, assembled.seq);
  assert.equal(afterUnit.rewound, false);
  assert.equal(afterUnit.startSeq, assembled.seq + 1);
  // Cursor on tool_call.start itself (incomplete) -> rewind to the start (duplicates only).
  const atStart = world.store.planReplay(plan.run_id, start.seq);
  assert.equal(atStart.rewound, true);
  assert.equal(atStart.startSeq, start.seq);
  // Cursor at the end of the log: nothing to replay.
  const caughtUp = world.store.planReplay(plan.run_id, world.store.lastSeq(plan.run_id));
  assert.equal(caughtUp.rewound, false);
  assert.equal(caughtUp.startSeq, world.store.lastSeq(plan.run_id) + 1);
});

test('a fresh client at cursor 0 rebuilds complete assembly state; the reference client matches a live consumer', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const live = new StreamClient({ runId: plan.run_id });
  deliverInOrder(live, world.store);
  const rebuilt = new StreamClient({ runId: plan.run_id });
  const replay = rebuilt.reconnect(world.store, { pageSize: 2 });
  assert.equal(replay.rewound, false);
  assert.equal(replay.cursorAfter, world.store.lastSeq(plan.run_id));
  assert.deepEqual(rebuilt.snapshotState(), live.snapshotState());
  assert.equal(rebuilt.assemblyGaps, 0);
  assert.equal(rebuilt.integrityErrors, 0);
  assert.equal(typesOf(world.store, plan.run_id).filter((t) => t === 'tool_call.assembled').length, 1);
});
