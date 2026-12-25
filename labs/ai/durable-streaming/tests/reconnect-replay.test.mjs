import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clonePlan,
  makeWorld,
  newClient,
  deliverInOrder,
  eventsOfType,
} from './helpers.mjs';
import { StreamClient } from '../src/stream-client.mjs';

test('heartbeat gap detection: a heartbeat reporting last_seq ahead of the cursor triggers backfill', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const events = world.store.all(runId);
  const cutEvent = events.find((event) => event.type === 'intent.persisted');
  const client = newClient(world, plan);
  deliverInOrder(client, world.store, { untilSeq: cutEvent.seq });
  assert.equal(client.cursor, cutEvent.seq);
  assert.equal(client.status, 'running');
  const seqBeforeHeartbeat = world.store.lastSeq(runId);

  world.clock.advance(1_000);
  const frame = world.store.heartbeat(runId, world.clock.now());
  assert.equal(frame.type, 'heartbeat');
  assert.equal(frame.last_seq, seqBeforeHeartbeat);
  assert.equal(frame.run_id, runId);
  assert.equal(world.store.lastSeq(runId), seqBeforeHeartbeat, 'heartbeats are not persisted and consume no seq');
  assert.equal(frame.seq, undefined);

  // Even though no event frame arrived, the heartbeat proves the log is ahead of us.
  assert.equal(client.heartbeat(frame, world.clock.now()), 'replay_needed');
  assert.equal(client.gapDetected, true);
  assert.equal(client.heartbeatsReceived, 1);
  assert.equal(client.lastHeartbeatLastSeq, seqBeforeHeartbeat);
  assert.equal(client.cursor, cutEvent.seq, 'heartbeat alone does not advance the cursor');

  const replay = client.reconnect(world.store, { pageSize: 2 });
  assert.equal(replay.rewound, false);
  assert.equal(replay.cursorAfter, seqBeforeHeartbeat);
  assert.equal(client.gapDetected, false, 'reconnect clears the gap flag once caught up');
  assert.equal(client.status, 'completed');
  assert.equal(client.terminal, true);

  const live = newClient(world, plan);
  deliverInOrder(live, world.store);
  assert.deepEqual(client.snapshotState(), live.snapshotState());
});

test('liveness uses a simulated clock: stale after > missedHeartbeats * interval; stale heartbeats do not signal a gap', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const client = new StreamClient({ runId, heartbeatIntervalMs: 1_000, missedHeartbeatLimit: 2 });
  assert.equal(client.checkLiveness(world.clock.now()), 'no_heartbeat');
  const t0 = world.clock.now();
  assert.equal(client.heartbeat({ type: 'heartbeat', run_id: runId, last_seq: 0, ts: t0 }, t0), 'ok');
  assert.equal(client.checkLiveness(t0), 'alive');
  assert.equal(client.checkLiveness(t0 + 1_999), 'alive');
  assert.equal(client.checkLiveness(t0 + 2_000), 'alive', 'exactly at the limit is not yet stale');
  assert.equal(client.checkLiveness(t0 + 2_001), 'stale');

  // A fresh heartbeat at the current simulated time restores liveness.
  const t1 = t0 + 3_000;
  assert.equal(client.heartbeat({ type: 'heartbeat', run_id: runId, last_seq: 0, ts: t1 }, t1), 'ok');
  assert.equal(client.checkLiveness(t1 + 1_000), 'alive');

  // Deliver only a prefix, then send a stale heartbeat whose last_seq is behind the cursor.
  deliverInOrder(client, world.store, { untilSeq: 3 });
  assert.equal(client.cursor, 3);
  assert.equal(client.gapDetected, false);
  assert.equal(
    client.heartbeat({ type: 'heartbeat', run_id: runId, last_seq: 1, ts: t1 + 1_000 }, t1 + 1_000),
    'stale_heartbeat',
  );
  assert.equal(client.gapDetected, false, 'a stale heartbeat is not proof of missed events');
  assert.equal(client.cursor, 3);
  // Catch up, then liveness reports terminal (no reconnect needed).
  client.reconnect(world.store);
  assert.equal(client.status, 'completed');
  assert.equal(client.checkLiveness(t1 + 1_001), 'terminal');
  assert.equal(
    client.heartbeat({ type: 'heartbeat', run_id: runId, last_seq: world.store.lastSeq(runId), ts: t1 + 1_001 }, t1 + 1_001),
    'terminal',
  );
});

test('heartbeat gap detected mid-fragment; rewind plus replay restores lost buffers and converges with a live consumer', () => {
  const plan = clonePlan('fragmented_unicode');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const deltas = eventsOfType(world.store, runId, 'tool_call.args_delta');
  const client = new StreamClient({ runId, pageSize: 2 });
  deliverInOrder(client, world.store, { untilSeq: deltas[1].seq });
  assert.equal(client.cursor, deltas[1].seq);
  client.dropTransientFragmentBuffers();
  world.clock.advance(1_500);
  const frame = world.store.heartbeat(runId, world.clock.now());
  assert.equal(client.heartbeat(frame, world.clock.now()), 'replay_needed');
  assert.equal(client.gapDetected, true);
  const replay = client.reconnect(world.store, { pageSize: 2 });
  assert.equal(replay.rewound, true);
  assert.equal(replay.startSeq, eventsOfType(world.store, runId, 'tool_call.start')[0].seq);
  assert.equal(replay.cursorAfter, world.store.lastSeq(runId));
  const call = client.calls.get('call_note');
  assert.equal(call.fragments.size, 7);
  assert.deepEqual(call.missingFragments, []);
  assert.equal(call.argsArrayMatch, true);
  assert.equal(client.assemblyGaps, 0);
  assert.equal(client.status, 'completed');
  const live = new StreamClient({ runId });
  deliverInOrder(live, world.store);
  assert.deepEqual(client.snapshotState(), live.snapshotState());
});

test('backfill pagination with pageSize 1 yields the same state as a live stream; caught-up replay is a no-op', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const total = world.store.lastSeq(runId);
  assert.ok(total > 20, `expected a multi-event trace, got ${total}`);

  const paged = new StreamClient({ runId, pageSize: 1 });
  const replay = paged.reconnect(world.store, { pageSize: 1 });
  assert.equal(replay.pages, total);
  assert.equal(replay.received, total);
  assert.equal(replay.rewound, false);
  assert.equal(replay.cursorAfter, total);
  assert.equal(paged.status, 'completed');
  assert.equal(paged.duplicates, 0);
  assert.equal(paged.assemblyGaps, 0);
  assert.equal(paged.integrityErrors, 0);

  const live = new StreamClient({ runId });
  deliverInOrder(live, world.store);
  assert.deepEqual(paged.snapshotState(), live.snapshotState());

  // Reconnecting when caught up reads zero events and changes nothing.
  const before = paged.snapshotState();
  const sentinel = paged.heartbeat(world.store.heartbeat(runId, world.clock.now()), world.clock.now());
  assert.equal(sentinel, 'terminal');
  const caughtUp = paged.reconnect(world.store, { pageSize: 1 });
  assert.equal(caughtUp.received, 0);
  assert.equal(caughtUp.pages, 0);
  assert.equal(caughtUp.cursorAfter, total);
  assert.deepEqual(paged.snapshotState(), before);
});

test('a cursor ahead of the durable log is rejected rather than silently clamped', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const total = world.store.lastSeq(runId);
  const future = new StreamClient({ runId, cursor: total + 3 });
  assert.throws(() => future.reconnect(world.store), /ahead of log/);
  const clockWorld = makeWorld();
  clockWorld.store.ensureRun('run_empty_01');
  assert.throws(
    () => new StreamClient({ runId: 'run_empty_01', cursor: 1 }).reconnect(clockWorld.store),
    /ahead of log/,
  );
  // 0-event replay on an empty run: plan has startSeq 1 > lastSeq 0 and performs no reads.
  const idle = new StreamClient({ runId: 'run_empty_01', cursor: 0 });
  const replay = idle.reconnect(clockWorld.store);
  assert.equal(replay.received, 0);
  assert.equal(replay.cursorAfter, 0);
  assert.equal(idle.status, 'idle');
});

test('reconnect for a wrong-run or malformed event is rejected; heartbeat for another run is rejected', () => {
  const plan = clonePlan('refund_and_notify');
  const runId = plan.run_id;
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const client = new StreamClient({ runId });
  const first = world.store.all(runId)[0];
  assert.throws(() => client.applyEvent({ ...first, run_id: 'run_other' }), /wrong run/);
  assert.throws(() => client.applyEvent({ ...first, seq: 0 }), /seq/);
  assert.throws(
    () => client.heartbeat({ type: 'heartbeat', run_id: 'run_other', last_seq: 0, ts: 0 }, 0),
    /wrong run/,
  );
  assert.throws(() => client.heartbeat({ type: 'event', run_id: runId, last_seq: 0 }, 0), /heartbeat frame/);
  assert.throws(() => client.heartbeat({ type: 'heartbeat', run_id: runId, last_seq: -1, ts: 0 }, 0), /last_seq/);
});
