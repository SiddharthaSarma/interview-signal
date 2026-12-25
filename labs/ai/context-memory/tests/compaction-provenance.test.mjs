import test from 'node:test';
import assert from 'node:assert/strict';
import { compactHistory, summarizeTurns, persistCompactionSummary } from '../src/compaction.mjs';
import { SimClock } from '../src/clock.mjs';
import { MemoryStore } from '../src/memory.mjs';
import { policyAnswer } from '../src/evals.mjs';
import { naiveAnswer } from '../src/naive-baseline.mjs';
import { renderMemoryItem } from '../src/context.mjs';

const USER = { tenant_id: 'tenant_a', user_id: 'user_1' };
const turns = [
  { turn_id: 't1', event_id: 'evt_1', role: 'user', text: 'My shipping address is 12 Old Mill Road.', facts: [{ key: 'shipping_address', value: '12 Old Mill Road' }] },
  { turn_id: 't2', event_id: 'evt_2', role: 'assistant', text: 'Noted.' },
  { turn_id: 't3', event_id: 'evt_3', role: 'user', text: 'My preferred tone is formal.', facts: [{ key: 'preferred_tone', value: 'formal' }] },
  { turn_id: 't4', event_id: 'evt_4', role: 'assistant', text: 'Got it.' },
  { turn_id: 't5', event_id: 'evt_5', role: 'user', text: 'Thanks.', facts: [] },
];

test('compactHistory keeps a recent tail and produces a non-authoritative summary with exact provenance', () => {
  const result = compactHistory({ turns, keepRecent: 2, session_id: 's1', now: 5_000 });
  assert.deepEqual(result.kept_turns.map((turn) => turn.turn_id), ['t4', 't5']);
  assert.deepEqual(result.compacted_turn_ids, ['t1', 't2', 't3']);
  const summary = result.summary;
  assert.equal(summary.kind, 'summary');
  assert.equal(summary.authoritative, false);
  assert.equal(summary.provenance.source, 'history_compaction');
  assert.equal(summary.provenance.method, 'extractive-topics-v1');
  assert.equal(summary.provenance.session_id, 's1');
  assert.equal(summary.provenance.created_at, 5_000);
  assert.deepEqual(summary.provenance.source_turn_ids, ['t1', 't2', 't3']);
  assert.deepEqual(summary.provenance.source_event_ids, ['evt_1', 'evt_2', 'evt_3']);
  assert.deepEqual(summary.source_turn_ids, ['t1', 't2', 't3']);
  // Topics/keys are retained; values are deliberately not copied into the summary.
  assert.match(summary.content, /Compacted 3 earlier turns/);
  assert.match(summary.content, /topics=shipping_address, preferred_tone/);
  assert.match(summary.content, /user_messages=2/);
  assert.match(summary.content, /assistant_messages=1/);
  assert.match(summary.content, /turn_ids=\[t1, t2, t3\]/);
  assert.equal(summary.content.includes('12 Old Mill Road'), false, 'summary does not carry authoritative fact values');
  assert.equal(summary.content.includes('formal'), false);
});

test('compactHistory is a no-op when the history already fits; summarizeTurns rejects empty input', () => {
  const short = compactHistory({ turns: turns.slice(0, 2), keepRecent: 2, now: 1 });
  assert.equal(short.summary, null);
  assert.deepEqual(short.kept_turns.map((turn) => turn.turn_id), ['t1', 't2']);
  assert.deepEqual(short.compacted_turn_ids, []);
  assert.throws(() => summarizeTurns({ turns: [] }), /non-empty/);
  assert.throws(() => compactHistory({ turns: 'nope' }), /array/);
  assert.throws(() => compactHistory({ turns, keepRecent: -1 }), /non-negative/);
  // keepRecent 0 compacts everything and keeps nothing.
  const all = compactHistory({ turns, keepRecent: 0, now: 1 });
  assert.deepEqual(all.kept_turns, []);
  assert.deepEqual(all.compacted_turn_ids, ['t1', 't2', 't3', 't4', 't5']);
  assert.match(all.summary.content, /Compacted 5 earlier turns/);
});

test('persisting a compaction summary keeps it non-authoritative and unable to override or answer alongside facts', () => {
  const clock = new SimClock(50_000);
  const store = new MemoryStore({ clock: () => clock.now() });
  const fact = store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane', authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s3_1', session_id: 's3' }, now: clock.now(),
  });
  const { summary } = compactHistory({ turns, keepRecent: 2, session_id: 's1', now: clock.now() });
  const persisted = persistCompactionSummary({
    store, tenant_id: USER.tenant_id, user_id: USER.user_id, summary, now: clock.now(),
  });
  assert.equal(persisted.record.kind, 'summary');
  assert.equal(persisted.record.authoritative, false);
  assert.equal(persisted.record.key, null);
  assert.equal(persisted.record.authority, 'model_inferred');
  assert.deepEqual(persisted.record.source_turn_ids, ['t1', 't2', 't3']);
  assert.equal(persisted.record.provenance.source, 'history_compaction');
  assert.equal(persisted.record.provenance.session_id, 's1');
  assert.equal(persisted.record.provenance.created_at, clock.now());
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address' }).memory_id, fact.record.memory_id);
  // Retrieve with a summary-matching query: the authoritative fact ranks ahead of the summary.
  const retrieved = store.retrieve({ ...USER, query: 'What is my shipping address?', now: clock.now() });
  assert.equal(retrieved[0].memory_id, fact.record.memory_id);
  const summaryItem = retrieved.find((record) => record.kind === 'summary');
  assert.equal(summaryItem.authoritative, false, 'summary is retrieved as labelled context, not state');
  assert.match(renderMemoryItem(summaryItem), /auth=non-authoritative/);
  assert.equal(
    policyAnswer({ records: store.snapshotRecords(), query: 'What is my shipping address?', ...USER, now: clock.now() }),
    '48 New Harbor Lane',
  );
  // Deleting the fact later also removes summaries derived from it (tested with an
  // explicit source_memory_ids link in ttl-deletion-artifacts.test.mjs).
  assert.equal(store.getRecord({ ...USER, memory_id: persisted.record.memory_id }).status, 'active');
});

test('a summary that mentions the old value cannot become the answer; naive baseline would include it', () => {
  const clock = new SimClock(60_000);
  const store = new MemoryStore({ clock: () => clock.now() });
  store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane', authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s3_2', session_id: 's3' }, now: clock.now(),
  });
  store.writeSummary({
    ...USER,
    content: 'Earlier summary: shipping address was 12 Old Mill Road.',
    provenance: { source: 'history_compaction', event_id: 'evt_compact_old', session_id: 's3' },
    source_turn_ids: ['old_t1'],
  });
  const records = store.snapshotRecords();
  assert.equal(policyAnswer({ records, query: 'What is my shipping address?', ...USER, now: clock.now() }), '48 New Harbor Lane');
  const naive = naiveAnswer({ records, query: 'What is my shipping address?' });
  assert.match(naive, /48 New Harbor Lane/);
  assert.match(naive, /12 Old Mill Road/, 'negative control: naive baseline surfaces the summary as if it were state');
});
