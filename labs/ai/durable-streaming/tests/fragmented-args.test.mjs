import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePlan, makeWorld, newClient, deliverInOrder, eventsOfType, typesOf } from './helpers.mjs';
import { argsHash, canonicalJson } from '../src/canonical.mjs';
import { validateToolArgs } from '../src/tools.mjs';
import { StreamClient } from '../src/stream-client.mjs';

test('fragmented args: harness reassembles by fragment_index, validates, and exposes args only after assembly', () => {
  const plan = clonePlan('refund_and_notify');
  const world = makeWorld();
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  const runId = plan.run_id;
  const start = eventsOfType(world.store, runId, 'tool_call.start');
  const deltas = eventsOfType(world.store, runId, 'tool_call.args_delta').filter((e) => e.data.call_id === 'call_refund_a');
  assert.equal(start.length, 2);
  assert.equal(deltas.length, 5, 'fragment sizes [13,7,11,5] + remainder produce 5 fragments');
  assert.deepEqual(
    deltas.map((e) => e.data.fragment_index),
    [0, 1, 2, 3, 4],
  );
  assert.equal(deltas.filter((e) => e.data.final).length, 1);
  assert.equal(deltas.at(-1).data.final, true);
  const joined = deltas.map((e) => e.data.fragment).join('');
  assert.deepEqual(JSON.parse(joined), plan.steps[0].args);
  const assembled = eventsOfType(world.store, runId, 'tool_call.assembled').find((e) => e.data.call_id === 'call_refund_a');
  assert.equal(assembled.data.fragment_count, 5);
  assert.equal(assembled.data.args_hash, argsHash(plan.steps[0].args));

  // Stream the call up to the last fragment, but NOT yet the assembled event.
  const client = newClient(world, plan);
  const assembledSeq = assembled.seq;
  deliverInOrder(client, world.store, { untilSeq: assembledSeq - 1 });
  const streamingCall = client.calls.get('call_refund_a');
  assert.equal(streamingCall.status, 'streaming');
  assert.equal(streamingCall.args, null, 'UI must not render partial fragments as complete args');
  assert.equal(streamingCall.assembled, false);
  assert.equal(client.intents.size, 0, 'no intent exists before assembly + validation');
  assert.equal(client.calls.get('call_refund_b'), undefined);
  // The harness has not executed the first call at this point in the log either.
  assert.equal(world.tool.attemptsFor('call_refund_a'), 1, 'the live run already executed; the client replay has not');
  assert.equal(world.tool.effectCount(), 2, 'client-side replay never dispatches tools');

  // Now the assembled event arrives: complete args become renderable.
  deliverInOrder(client, world.store, { fromSeq: assembledSeq, untilSeq: assembledSeq });
  const assembledCall = client.calls.get('call_refund_a');
  assert.equal(assembledCall.status, 'assembled');
  assert.deepEqual(assembledCall.args, plan.steps[0].args);
  assert.equal(assembledCall.fragments.size, 5);
  assert.deepEqual(assembledCall.missingFragments, []);
  assert.equal(assembledCall.argsArrayMatch, true);
  assert.equal(client.assemblyGaps, 0);
  assert.equal(client.integrityErrors, 0);
});

test('fragment boundaries can split a UTF-16 surrogate pair; reassembly by concatenation is lossless', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  const runId = plan.run_id;
  const deltas = eventsOfType(world.store, runId, 'tool_call.args_delta').filter(
    (e) => e.data.call_id === 'call_note',
  );
  assert.equal(deltas.length, 7, 'sizes [15,9,7,12,6,10] + remainder on a 75-code-unit JSON string');
  assert.equal(deltas.filter((e) => e.data.final).length, 1);
  const fragments = deltas.map((e) => e.data.fragment);
  assert.match(fragments[0], /[\uD800-\uDBFF]$/, 'first fragment ends with a lone high surrogate');
  assert.match(fragments[1], /^[\uDC00-\uDFFF]/, 'second fragment starts with the matching low surrogate');
  const canonical = canonicalJson(plan.steps[0].args);
  assert.equal(fragments.join(''), canonical, 'the harness streams canonical JSON, sorted keys');
  const parsed = JSON.parse(fragments.join(''));
  assert.equal(parsed.note, 'café 🧾 退款 — customer asked to split delivery');
  assert.equal([...parsed.note].length, 44, 'JS code units vs code points are not interchangeable');
  assert.equal(parsed.note.length, 45, 'the receipt emoji takes two UTF-16 code units');
  assert.equal(canonical.length, 75, '75 UTF-16 code units for 74 code points');

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  const call = client.calls.get('call_note');
  assert.deepEqual(call.args, plan.steps[0].args);
  assert.equal(call.argsArrayMatch, true);
  assert.equal(client.assemblyGaps, 0);
  assert.equal(world.tool.effectCount(), 1);
  const intent = client.intents.get(call.intent_id);
  assert.equal(intent.args_hash, argsHash(plan.steps[0].args));
});

test('schema-invalid fragmented args are rejected before any write-ahead intent or tool call', () => {
  const plan = clonePlan('schema_invalid');
  const world = makeWorld();
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  const runId = plan.run_id;
  const rejected = eventsOfType(world.store, runId, 'tool_call.rejected');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].data.reason, 'schema_invalid');
  assert.match(rejected[0].data.detail, /amount_cents/);
  assert.equal(eventsOfType(world.store, runId, 'intent.persisted').length, 0);
  assert.equal(eventsOfType(world.store, runId, 'intent.sent').length, 0);
  assert.equal(world.tool.attempts.length, 0, 'no executor call for a rejected proposal');
  assert.equal(world.tool.effectCount(), 0);
  assert.deepEqual(result.effects_committed, []);
  assert.equal(result.result, 'Rejected invalid proposal; no refund executed.');
  const stepCompleted = eventsOfType(world.store, runId, 'step.completed');
  assert.equal(stepCompleted[0].data.outcome, 'rejected');

  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  const call = client.calls.get('call_bad_amount');
  assert.equal(call.status, 'rejected');
  assert.equal(call.args, null);
  assert.equal(call.rejected_reason, 'schema_invalid');
  assert.equal(client.intents.size, 0);
  assert.equal(client.status, 'completed');
  assert.deepEqual(client.terminalEffects, []);
});

test('invalid JSON in a fragmented tool call is rejected before intent persistence; the run still finishes', () => {
  const plan = {
    run_id: 'run_bad_json_01',
    plan_version: 'synthetic-v1',
    task: 'Synthetic: truncated JSON fragments must never become a tool call.',
    steps: [
      {
        kind: 'tool',
        call_id: 'call_truncated',
        tool: 'issue_refund',
        arg_fragments: ['{"payment_id":"pay_syn_5",', '"amount_cents":800'],
      },
      { kind: 'final', text: 'Truncated proposal rejected.' },
    ],
  };
  const world = makeWorld();
  const result = world.runner.runToCompletion({ plan });
  assert.equal(result.status, 'completed');
  const rejected = eventsOfType(world.store, plan.run_id, 'tool_call.rejected');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].data.reason, 'json_parse_error');
  assert.equal(eventsOfType(world.store, plan.run_id, 'intent.persisted').length, 0);
  assert.equal(world.tool.attempts.length, 0);
  assert.equal(world.tool.effectCount(), 0);
  const client = newClient(world, plan);
  deliverInOrder(client, world.store);
  assert.equal(client.calls.get('call_truncated').status, 'rejected');
  assert.equal(client.calls.get('call_truncated').rejected_reason, 'json_parse_error');
  assert.equal(client.status, 'completed');
});

test('tool arg validation rejects unknown tools, unexpected fields, bad types, and out-of-range values', () => {
  assert.equal(validateToolArgs('no_such_tool', {}).reason, 'unknown_tool');
  assert.equal(validateToolArgs('issue_refund', null).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', []).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { payment_id: 'p', amount_cents: 1, extra: true }).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { payment_id: 'p', amount_cents: 1.5 }).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { payment_id: 'p', amount_cents: 0 }).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { payment_id: 'p', amount_cents: 100_001 }).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { payment_id: '', amount_cents: 100 }).reason, 'schema_invalid');
  assert.equal(validateToolArgs('issue_refund', { amount_cents: 100 }).reason, 'schema_invalid');
  const ok = validateToolArgs('issue_refund', {
    payment_id: 'pay_1',
    amount_cents: 100,
    reason: 'duplicate',
    ignored_not_allowed: undefined,
  });
  assert.equal(ok.reason, 'schema_invalid', 'undefined-valued extra fields are still unexpected keys');
  const valid = validateToolArgs('issue_refund', { payment_id: 'pay_1', amount_cents: 100, reason: 'duplicate' });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.args, { payment_id: 'pay_1', amount_cents: 100, reason: 'duplicate' });
});

test('reconnect mid-fragment rewinds the incomplete unit and restores lost transient fragment buffers', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const runId = plan.run_id;
  const deltas = eventsOfType(world.store, runId, 'tool_call.args_delta');
  const cutSeq = deltas[1].seq; // after two fragments, well before tool_call.assembled

  const interrupted = new StreamClient({ runId, pageSize: 2 });
  deliverInOrder(interrupted, world.store, { untilSeq: cutSeq });
  const callBefore = interrupted.calls.get('call_note');
  assert.equal(callBefore.status, 'streaming');
  assert.equal(callBefore.args, null);
  assert.equal(callBefore.fragments.size, 2);
  assert.equal(interrupted.cursor, cutSeq);

  // Simulate the UI restoring its cursor/assembled state but not the volatile
  // per-delta fragment buffers (e.g., a snapshot that only stores rendered calls).
  interrupted.dropTransientFragmentBuffers();
  assert.equal(interrupted.calls.get('call_note').fragments.size, 0);

  const replay = interrupted.reconnect(world.store, { pageSize: 2 });
  assert.equal(replay.cursorAtStart, cutSeq);
  assert.equal(replay.rewound, true);
  assert.equal(replay.startSeq, eventsOfType(world.store, runId, 'tool_call.start')[0].seq);
  assert.ok(replay.pages >= 2, 'backfill paginates through rewound + new events');
  assert.equal(replay.cursorAfter, world.store.lastSeq(runId));

  const call = interrupted.calls.get('call_note');
  assert.deepEqual(call.args, plan.steps[0].args);
  assert.equal(call.fragments.size, 7, 'all seven fragments restored by the rewound replay');
  assert.deepEqual(call.missingFragments, []);
  assert.equal(call.argsArrayMatch, true);
  assert.equal(interrupted.assemblyGaps, 0);
  assert.equal(interrupted.integrityErrors, 0);
  assert.equal(interrupted.duplicates, 3, 'start + two deltas are re-sent by the rewind and deduped');
  assert.equal(interrupted.status, 'completed');
  assert.equal(world.tool.effectCount(), 1, 'client stream resume does not re-execute the tool');

  const live = new StreamClient({ runId });
  deliverInOrder(live, world.store);
  assert.deepEqual(interrupted.snapshotState(), live.snapshotState());
});

test('negative: a tail-only replay with lost fragment buffers reports an assembly gap', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const runId = plan.run_id;
  const start = eventsOfType(world.store, runId, 'tool_call.start')[0];
  const deltas = eventsOfType(world.store, runId, 'tool_call.args_delta');
  const cutSeq = deltas[1].seq;
  const client = new StreamClient({ runId });
  deliverInOrder(client, world.store, { untilSeq: cutSeq });
  client.dropTransientFragmentBuffers();
  // Tail-only read: no unit rewind, so the first three fragments never arrive again.
  const tail = world.store.readSince(runId, cutSeq, { limit: 1000 });
  for (const event of tail.events) client.applyEvent(event);
  const call = client.calls.get('call_note');
  assert.deepEqual(call.missingFragments, [0, 1], 'fragments 0 and 1 arrived before the drop; 2..6 arrive in the tail');
  assert.equal(call.argsArrayMatch, null, 'integrity cannot be checked without every fragment');
  assert.equal(client.assemblyGaps, 1);
  assert.equal(client.duplicates, 0);
  // The assembled event still carries full args for rendering, which is exactly why a
  // missing-fragment gap needs an explicit diagnostic rather than silent success.
  assert.deepEqual(call.args, plan.steps[0].args);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.assembled')[0].data.fragment_count, 7);
  assert.equal(eventsOfType(world.store, runId, 'tool_call.start').length, 1);
  assert.ok(start.seq < deltas[0].seq);
});

test('duplicate fragments are idempotent; conflicting fragments at the same index are a protocol error', () => {
  const plan = clonePlan('fragmented_unicode');
  const world = makeWorld();
  world.runner.runToCompletion({ plan });
  const runId = plan.run_id;
  const events = world.store.all(runId);
  const startSeq = events.find((e) => e.type === 'tool_call.start').seq;
  const firstDelta = events.find((e) => e.type === 'tool_call.args_delta');
  const client = new StreamClient({ runId });
  deliverInOrder(client, world.store, { untilSeq: firstDelta.seq });
  assert.equal(client.cursor, firstDelta.seq);
  // Same bytes at the same index are harmless if re-delivered under a new event ID.
  client.applyEvent({
    run_id: runId,
    seq: client.cursor + 1,
    event_id: 'evt_retry_same_fragment',
    step_id: firstDelta.step_id,
    ts: 0,
    type: 'tool_call.args_delta',
    data: { ...firstDelta.data, final: false },
  });
  assert.equal(client.calls.get('call_note').fragments.size, 1);
  // Different bytes at an already-seen index are rejected, not silently overwritten.
  assert.throws(
    () =>
      client.applyEvent({
        run_id: runId,
        seq: client.cursor + 1,
        event_id: 'evt_retry_conflict',
        step_id: firstDelta.step_id,
        ts: 0,
        type: 'tool_call.args_delta',
        data: { ...firstDelta.data, fragment: 'TAMPERED', final: false },
      }),
    /conflicting_fragment/,
  );
  assert.equal(client.cursor, firstDelta.seq + 1, 'the conflicting event did not advance the cursor');
  assert.equal(startSeq < firstDelta.seq, true);
});
