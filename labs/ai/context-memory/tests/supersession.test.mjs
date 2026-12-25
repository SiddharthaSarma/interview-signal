import test from 'node:test';
import assert from 'node:assert/strict';
import { SimClock } from '../src/clock.mjs';
import { MemoryStore } from '../src/memory.mjs';
import { policyAnswer } from '../src/evals.mjs';

function world() {
  const clock = new SimClock(10_000);
  const store = new MemoryStore({ clock: () => clock.now() });
  return { clock, store };
}

const USER = { tenant_id: 'tenant_a', user_id: 'user_1' };
const provenance = (event_id, session_id = 's1') => ({
  source: 'user_message',
  event_id,
  session_id,
});

test('contradiction: equal-or-higher authority supersedes the old active fact, keeping the audit chain and provenance', () => {
  const { clock, store } = world();
  const first = store.writeFact({
    ...USER, key: 'shipping_address', value: '12 Old Mill Road',
    authority: 'user_confirmed', provenance: provenance('evt_s1_101'), now: clock.now(),
  });
  assert.equal(first.action, 'created');
  assert.equal(first.record.status, 'active');
  assert.equal(first.record.authoritative, true);
  assert.equal(first.changed, true);
  const versionAfterFirst = store.version;

  // Repeating the same confirmed value is a no-op confirmation, not a new row.
  const repeat = store.writeFact({
    ...USER, key: 'shipping_address', value: '12 Old Mill Road',
    authority: 'user_confirmed', provenance: provenance('evt_s1_102'), now: clock.now() + 10,
  });
  assert.equal(repeat.action, 'confirmed');
  assert.equal(repeat.changed, false);
  assert.equal(repeat.record.memory_id, first.record.memory_id);
  assert.equal(store.version, versionAfterFirst, 'confirmation does not change the active view');

  clock.advance(3_000);
  const second = store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane',
    authority: 'user_confirmed', provenance: provenance('evt_s3_301', 's3'), now: clock.now(),
  });
  assert.equal(second.action, 'superseded');
  assert.equal(second.changed, true);
  assert.equal(second.record.supersedes, first.record.memory_id);
  assert.equal(second.previous.status, 'superseded');
  assert.equal(second.previous.superseded_by, second.record.memory_id);
  assert.equal(store.version, versionAfterFirst + 1);

  // Audit chain: both rows kept; old is never active or answerable again.
  const chain = store.historyFor({ ...USER, key: 'shipping_address' });
  assert.deepEqual(chain.map((record) => [record.memory_id, record.status]), [
    [first.record.memory_id, 'superseded'],
    [second.record.memory_id, 'active'],
  ]);
  assert.equal(chain[0].superseded_by, chain[1].memory_id);
  assert.equal(chain[0].provenance.event_id, 'evt_s1_101');
  assert.equal(chain[1].provenance.event_id, 'evt_s3_301');
  assert.equal(chain[1].provenance.session_id, 's3');
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address' }).value, '48 New Harbor Lane');
  const retrieved = store.retrieve({ ...USER, query: 'What is my shipping address?' });
  assert.deepEqual(retrieved.map((record) => record.value), ['48 New Harbor Lane']);
  assert.equal(retrieved.some((record) => record.value === '12 Old Mill Road'), false);
  assert.equal(policyAnswer({ records: store.snapshotRecords(), query: 'What is my shipping address?', ...USER, now: clock.now() }), '48 New Harbor Lane');
});

test('a lower-authority contradiction is rejected for audit and never becomes active or overrides', () => {
  const { clock, store } = world();
  const confirmed = store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane',
    authority: 'user_confirmed', provenance: provenance('evt_s3_301'), now: clock.now(),
  });
  const versionBefore = store.version;
  const auditBefore = store.auditVersion;
  const candidate = store.writeFact({
    ...USER, key: 'shipping_address', value: '99 Speculative Street',
    authority: 'model_inferred', provenance: { source: 'model_inference', event_id: 'evt_model_88', session_id: 's4' }, now: clock.now() + 100,
  });
  assert.equal(candidate.action, 'rejected_lower_authority');
  assert.equal(candidate.changed, false);
  assert.equal(candidate.record.status, 'rejected');
  assert.equal(candidate.record.rejected_reason, 'lower_authority');
  assert.equal(candidate.previous.memory_id, confirmed.record.memory_id);
  assert.equal(candidate.previous.status, 'active');
  assert.equal(store.version, versionBefore, 'a rejected candidate does not change the active memory view');
  assert.equal(store.auditVersion, auditBefore + 1, 'but the audit log records the attempt');
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address' }).value, '48 New Harbor Lane');
  const retrieved = store.retrieve({ ...USER, query: 'What is my shipping address?' });
  assert.deepEqual(retrieved.map((record) => record.value), ['48 New Harbor Lane']);
  const chain = store.historyFor({ ...USER, key: 'shipping_address' });
  assert.deepEqual(chain.map((record) => record.status), ['active', 'rejected']);
  assert.equal(candidate.record.provenance.event_id, 'evt_model_88');
});

test('a higher authority (user-confirmed) can supersede a lower-authority active fact; equal authority newest wins', () => {
  const { clock, store } = world();
  const inferred = store.writeFact({
    ...USER, key: 'shipping_address', value: '1 Inferred Lane',
    authority: 'model_inferred', provenance: { source: 'model_inference', event_id: 'evt_model_1' }, now: clock.now(),
  });
  assert.equal(inferred.action, 'created');
  clock.advance(500);
  const confirmed = store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane',
    authority: 'user_confirmed', provenance: provenance('evt_s3_1'), now: clock.now(),
  });
  assert.equal(confirmed.action, 'superseded');
  assert.equal(confirmed.previous.memory_id, inferred.record.memory_id);
  assert.equal(confirmed.record.supersedes, inferred.record.memory_id);

  clock.advance(500);
  const newerConfirmed = store.writeFact({
    ...USER, key: 'shipping_address', value: '9 Final Court',
    authority: 'user_confirmed', provenance: provenance('evt_s4_1', 's4'), now: clock.now(),
  });
  assert.equal(newerConfirmed.action, 'superseded', 'equal authority: the newer confirmed statement wins');
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address' }).value, '9 Final Court');
  const statuses = store.historyFor({ ...USER, key: 'shipping_address' }).map((r) => r.status);
  assert.deepEqual(statuses, ['superseded', 'superseded', 'active']);
});

test('derived summaries are non-authoritative: they cannot supersede facts, be superseded, or answer a fact query', () => {
  const { clock, store } = world();
  const fact = store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane',
    authority: 'user_confirmed', provenance: provenance('evt_s3_301'), now: clock.now(),
  });
  const summary = store.writeSummary({
    ...USER,
    content: 'Earlier summary: shipping address was 12 Old Mill Road.',
    provenance: { source: 'history_compaction', event_id: 'evt_compact_1', session_id: 's3' },
    source_turn_ids: ['t1', 't2'],
    now: clock.now() + 50,
  });
  assert.equal(summary.record.kind, 'summary');
  assert.equal(summary.record.authoritative, false);
  assert.equal(summary.record.key, null);
  assert.equal(summary.record.authority, 'model_inferred');
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address' }).memory_id, fact.record.memory_id);

  // A summary written with a high authority label is still forced non-authoritative.
  const forced = store.writeSummary({
    ...USER,
    content: 'Summary labelled user_confirmed by mistake.',
    provenance: { source: 'history_compaction', event_id: 'evt_compact_2' },
    authority: 'user_confirmed',
  });
  assert.equal(forced.record.authoritative, false);

  // Retrieval returns the fact first (authoritative tie-break), then the labelled summary.
  const retrieved = store.retrieve({ ...USER, query: 'What is my shipping address?' });
  assert.equal(retrieved[0].memory_id, fact.record.memory_id);
  assert.equal(retrieved[0].authoritative, true);
  const retrievedSummary = retrieved.find((record) => record.memory_id === summary.record.memory_id);
  assert.equal(retrievedSummary.authoritative, false);
  assert.equal(retrievedSummary.kind, 'summary');

  // The answer policy ignores summaries even if their text mentions the old address.
  assert.equal(
    policyAnswer({ records: store.snapshotRecords(), query: 'What is my shipping address?', ...USER, now: clock.now() }),
    '48 New Harbor Lane',
  );

  // Writing another confirmed fact supersedes only the active fact, never the summary.
  const updated = store.writeFact({
    ...USER, key: 'shipping_address', value: '9 Final Court',
    authority: 'user_confirmed', provenance: provenance('evt_s4_1', 's4'), now: clock.now() + 100,
  });
  assert.equal(updated.action, 'superseded');
  assert.equal(store.getRecord({ ...USER, memory_id: summary.record.memory_id }).status, 'active');
  assert.equal(store.getRecord({ ...USER, memory_id: summary.record.memory_id }).superseded_by, null);
});

test('tenant and user scoping: cross-tenant reads are not found, and same-key writes never supersede across scopes', () => {
  const { clock, store } = world();
  const a = store.writeFact({
    tenant_id: 'tenant_a', user_id: 'user_1', key: 'shipping_address', value: '1 Tenant A Way',
    authority: 'user_confirmed', provenance: provenance('evt_a_1'), now: clock.now(),
  });
  const b = store.writeFact({
    tenant_id: 'tenant_b', user_id: 'user_1', key: 'shipping_address', value: '2 Tenant B Way',
    authority: 'user_confirmed', provenance: provenance('evt_b_1'), now: clock.now(),
  });
  const a2 = store.writeFact({
    tenant_id: 'tenant_a', user_id: 'user_2', key: 'shipping_address', value: '3 Tenant A User 2 Way',
    authority: 'user_confirmed', provenance: provenance('evt_a2_1'), now: clock.now(),
  });
  assert.equal(a.action, 'created');
  assert.equal(b.action, 'created', 'same key in another tenant is independent');
  assert.equal(a2.action, 'created', 'same key for another user in the same tenant is independent');
  assert.equal(store.getRecord({ tenant_id: 'tenant_b', user_id: 'user_1', memory_id: a.record.memory_id }), null);
  assert.equal(store.getRecord({ tenant_id: 'tenant_a', user_id: 'user_2', memory_id: a.record.memory_id }), null);
  assert.equal(store.getRecord({ tenant_id: 'tenant_a', user_id: 'user_1', memory_id: a.record.memory_id }).value, '1 Tenant A Way');
  assert.deepEqual(
    store.retrieve({ tenant_id: 'tenant_b', user_id: 'user_1', query: 'What is my shipping address?', now: clock.now() }).map((r) => r.value),
    ['2 Tenant B Way'],
  );
  assert.deepEqual(
    store.retrieve({ tenant_id: 'tenant_c', user_id: 'user_1', query: 'What is my shipping address?', now: clock.now() }),
    [],
  );
  assert.equal(store.activeFact({ tenant_id: 'tenant_b', user_id: 'user_1', key: 'shipping_address', now: clock.now() }).value, '2 Tenant B Way');
  // No cross-scope audit leakage either.
  assert.equal(store.historyFor({ tenant_id: 'tenant_b', user_id: 'user_1', key: 'shipping_address' }).length, 1);
  assert.equal(store.recordsFor({ tenant_id: 'tenant_b', user_id: 'user_1', includeClosed: true }).length, 1);
});

test('TTL: active before expires_at, excluded at the boundary, swept with tombstones, and writes after expiry create fresh facts', () => {
  const { clock, store } = world(); // 10_000
  const ttl = store.writeFact({
    ...USER, key: 'preferred_tone', value: 'formal', authority: 'user_confirmed',
    provenance: provenance('evt_s1_1'), ttl_ms: 5_000, now: clock.now(),
  });
  assert.equal(ttl.record.expires_at, 15_000);
  assert.equal(store.activeFact({ ...USER, key: 'preferred_tone', now: 14_999 }).memory_id, ttl.record.memory_id);
  assert.equal(store.retrieve({ ...USER, query: 'What is my preferred tone?', now: 14_999 }).length, 1);
  assert.equal(store.activeFact({ ...USER, key: 'preferred_tone', now: 15_000 }), null, 'TTL boundary is exclusive');
  assert.deepEqual(store.retrieve({ ...USER, query: 'What is my preferred tone?', now: 15_000 }), []);
  assert.equal(
    policyAnswer({ records: store.snapshotRecords(), query: 'What is my preferred tone?', ...USER, now: 15_000 }),
    'unknown',
  );
  // Retrieval excluded it already, but the sweep is what records tombstones for artifacts.
  const swept = store.sweepExpired({ now: 15_000 });
  assert.deepEqual(swept.root_ids, [ttl.record.memory_id]);
  assert.equal(store.getRecord({ ...USER, memory_id: ttl.record.memory_id }).status, 'expired');
  assert.equal(store.tombstones.get(ttl.record.memory_id).reason, 'ttl_expired');
  assert.deepEqual(store.sweepExpired({ now: 15_001 }).root_ids, [], 'expiry sweep is idempotent');
  // A new write after expiry starts a new active fact instead of superseding an expired one.
  const fresh = store.writeFact({
    ...USER, key: 'preferred_tone', value: 'concise', authority: 'user_confirmed',
    provenance: provenance('evt_s5_1', 's5'), now: 16_000,
  });
  assert.equal(fresh.action, 'created');
  assert.equal(store.activeFact({ ...USER, key: 'preferred_tone', now: 16_000 }).value, 'concise');
});

test('importRecords validates canonical fixture records and rejects duplicates or malformed facts', () => {
  const { store } = world();
  const imported = store.importRecords([
    {
      memory_id: 'mem_i1', tenant_id: 'tenant_a', user_id: 'user_1', key: 'shipping_address',
      value: '1 Imported Way', kind: 'fact', authority: 'user_confirmed', authoritative: true,
      provenance: { source: 'user_message', event_id: 'evt_i1' }, status: 'active',
    },
    {
      memory_id: 'mem_i2', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'summary',
      content: 'Imported summary', authority: 'model_inferred', authoritative: false,
      provenance: { source: 'history_compaction', event_id: 'evt_i2' }, status: 'active',
    },
  ]);
  assert.equal(imported, 2);
  assert.equal(store.getRecord({ tenant_id: 'tenant_a', user_id: 'user_1', memory_id: 'mem_i1' }).value, '1 Imported Way');
  assert.throws(() => store.importRecords([{ memory_id: 'mem_i1', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'fact', key: 'k', value: 'v', provenance: {} }]), /duplicate memory_id/);
  assert.throws(() => store.importRecords([{ memory_id: 'mem_x', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'fact', value: 'v', provenance: {} }]), /requires key and value/);
  assert.throws(() => store.importRecords([{ memory_id: 'mem_y', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'summary', provenance: {} }]), /requires content/);
  assert.throws(() => store.importRecords([{ memory_id: 'mem_z', tenant_id: '', user_id: 'user_1', kind: 'summary', content: 'x', provenance: {} }]), /tenant_id/);
  assert.throws(() => store.importRecords([{ memory_id: 'mem_w', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'mystery', content: 'x', provenance: {} }]), /unsupported kind/);
});
