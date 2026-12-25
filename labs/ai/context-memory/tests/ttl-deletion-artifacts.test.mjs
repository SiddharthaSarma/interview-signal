import test from 'node:test';
import assert from 'node:assert/strict';
import { SimClock } from '../src/clock.mjs';
import { MemoryStore } from '../src/memory.mjs';
import { ArtifactStore } from '../src/artifacts.mjs';
import { naiveRestore } from '../src/naive-baseline.mjs';
import { policyAnswer } from '../src/evals.mjs';

const USER = { tenant_id: 'tenant_a', user_id: 'user_1' };
const CANARY = 'CANARY-ADDR-7F3A';
const TTL_CANARY = 'TTL-CANARY-2B';

function world(start = 10_000) {
  const clock = new SimClock(start);
  const artifacts = new ArtifactStore({ clock: () => clock.now() });
  const store = new MemoryStore({ clock: () => clock.now(), artifacts });
  return { clock, artifacts, store };
}

function seedCanaryMemory(store, id = 'mem_addr_canary') {
  const fact = store.writeFact({
    ...USER,
    memory_id: id,
    key: 'shipping_address',
    value: CANARY,
    authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s1_701', session_id: 's1' },
  });
  const summary = store.writeSummary({
    ...USER,
    memory_id: 'mem_summary_canary',
    content: `Earlier summary: shipping address was ${CANARY}.`,
    provenance: { source: 'history_compaction', event_id: 'evt_compact_701', session_id: 's1' },
    source_memory_ids: [fact.record.memory_id],
    source_turn_ids: ['t1', 't2'],
  });
  const other = store.writeFact({
    ...USER,
    memory_id: 'mem_order_keep',
    key: 'order_id',
    value: 'ord-syn-4417',
    authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s2_702', session_id: 's2' },
  });
  return { fact: fact.record, summary: summary.record, other: other.record };
}

test('deletion cascades to derived summaries and tombstones; raw backups keep content until purge, restore already blocks resurrection', () => {
  const { clock, artifacts, store } = world();
  const { fact, summary, other } = seedCanaryMemory(store);
  const checkpoint = artifacts.createCheckpoint({ label: 'post-session checkpoint', records: store.snapshotRecords() });
  const backup = artifacts.createBackup({ label: 'pre-deletion nightly backup', records: store.snapshotRecords() });
  assert.equal(checkpoint.records.length, 3);
  assert.equal(backup.records.length, 3);
  assert.ok(artifacts.serialize().includes(CANARY), 'raw artifacts contain the canary before deletion + purge');

  const deletion = store.deleteMemory(fact.memory_id, { reason: 'user_request_erasure' });
  assert.equal(deletion.deleted, true);
  assert.deepEqual(deletion.cascaded_summary_ids, [summary.memory_id]);
  assert.deepEqual(deletion.disposed_ids.sort(), [fact.memory_id, summary.memory_id].sort());
  assert.equal(store.getRecord({ ...USER, memory_id: fact.memory_id }).status, 'deleted');
  assert.equal(store.getRecord({ ...USER, memory_id: summary.memory_id }).status, 'deleted');
  assert.equal(store.getRecord({ ...USER, memory_id: summary.memory_id }).deletion_reason, 'source_user_request_erasure');
  assert.equal(store.tombstones.get(fact.memory_id).reason, 'user_request_erasure');
  assert.equal(artifacts.isTombstoned(fact.memory_id), true);
  assert.equal(artifacts.isTombstoned(summary.memory_id), true);
  // Deleted records are gone from retrieval and from authoritative answers.
  assert.deepEqual(store.retrieve({ ...USER, query: 'What is my shipping address?' }), []);
  assert.equal(policyAnswer({ records: store.snapshotRecords(), query: 'What is my shipping address?', ...USER, now: clock.now() }), 'unknown');
  // Other records are untouched.
  assert.equal(store.getRecord({ ...USER, memory_id: other.memory_id }).status, 'active');
  // Idempotent second delete.
  const again = store.deleteMemory(fact.memory_id);
  assert.equal(again.deleted, false);
  assert.equal(again.reason, 'already_disposed');
  // The raw artifact bytes still contain the canary before purge: tombstones alone do
  // not erase data at rest.
  assert.ok(artifacts.serialize().includes(CANARY), 'RAW backup content is still present until purge');
  assert.equal(artifacts.getArtifact(backup.artifact_id).records.length, 3);

  // Logical restore applies tombstones + summary cascade: deleted content does not come back.
  const restored = artifacts.restore(checkpoint.artifact_id, { now: clock.now() });
  assert.deepEqual(restored.records.map((record) => record.memory_id), [other.memory_id]);
  assert.deepEqual(
    restored.excluded.map((entry) => entry.memory_id).sort(),
    [fact.memory_id, summary.memory_id].sort(),
  );
  // The naive restore ignores tombstones and would resurrect everything.
  const naive = naiveRestore({ artifact: checkpoint });
  assert.equal(naive.records.length, 3);
  assert.ok(JSON.stringify(naive.records).includes(CANARY));

  // Purge rewrites every artifact; now the canary is gone at rest too.
  const purge = artifacts.purgeDisposed({ now: clock.now() });
  assert.equal(purge.artifacts_scanned, 2);
  assert.equal(purge.artifacts_rewritten, 2);
  assert.equal(purge.records_removed, 4, 'fact + summary removed from checkpoint and backup');
  assert.deepEqual(purge.removed.map((entry) => entry.memory_id).sort(), [fact.memory_id, fact.memory_id, summary.memory_id, summary.memory_id].sort());
  assert.equal(artifacts.serialize().includes(CANARY), false, 'purged artifacts contain no canary bytes');
  assert.equal(artifacts.serialize().includes('Earlier summary'), false);
  assert.equal(artifacts.getArtifact(checkpoint.artifact_id).records.length, 1);
  assert.equal(artifacts.getArtifact(backup.artifact_id).records.length, 1);
  assert.equal(artifacts.getArtifact(backup.artifact_id).records[0].memory_id, other.memory_id);
  assert.equal(artifacts.getArtifact(backup.artifact_id).purged_at, clock.now());
  // Purge is idempotent.
  const secondPurge = artifacts.purgeDisposed({ now: clock.now() + 1_000 });
  assert.equal(secondPurge.artifacts_scanned, 2);
  assert.equal(secondPurge.artifacts_rewritten, 0);
  assert.equal(secondPurge.records_removed, 0);
  // Restore after purge returns only surviving data.
  const restoredAfter = artifacts.restore(backup.artifact_id, { now: clock.now() });
  assert.deepEqual(restoredAfter.records.map((record) => record.memory_id), [other.memory_id]);
  assert.deepEqual(restoredAfter.excluded, []);
  // A new backup taken after death contains no deleted content at all.
  const freshBackup = artifacts.createBackup({ label: 'post-purge', records: store.snapshotRecords() });
  assert.equal(artifacts.getArtifact(freshBackup.artifact_id).records.length, 1);
  assert.equal(artifacts.serialize().includes(CANARY), false);
});

test('TTL: retrieval excludes at expires_at; sweep records tombstones; pre-sweep restore excludes expired sources and derived summaries; purge removes them', () => {
  const { clock, artifacts, store } = world();
  const fact = store.writeFact({
    ...USER,
    memory_id: 'mem_ttl_canary',
    key: 'shipping_address',
    value: TTL_CANARY,
    authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s1_801', session_id: 's1' },
    ttl_ms: 5_000, // expires at 15_000
  });
  assert.equal(fact.record.expires_at, 15_000);
  store.writeSummary({
    ...USER,
    memory_id: 'mem_ttl_summary',
    content: `Earlier summary: shipping address was ${TTL_CANARY}.`,
    provenance: { source: 'history_compaction', event_id: 'evt_compact_801', session_id: 's1' },
    source_memory_ids: ['mem_ttl_canary'],
    source_turn_ids: ['t1'],
  });
  store.writeFact({
    ...USER, memory_id: 'mem_keep_order', key: 'order_id', value: 'ord-syn-9001',
    authority: 'user_confirmed', provenance: { source: 'user_message', event_id: 'evt_s1_802', session_id: 's1' },
  });
  const checkpoint = artifacts.createCheckpoint({ label: 'before ttl expiry', records: store.snapshotRecords() });
  const backup = artifacts.createBackup({ label: 'pre-expiry backup', records: store.snapshotRecords() });
  assert.ok(artifacts.serialize().includes(TTL_CANARY));

  // Just before expiry: active, retrievable, restorable.
  clock.advance(4_999); // now 14_999
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address', now: clock.now() }).memory_id, 'mem_ttl_canary');
  // Retrieval includes the authoritative fact first and the labelled summary (which is
  // derived from the still-current fact and is not an answer source).
  const beforeExpiry = store.retrieve({ ...USER, query: 'What is my shipping address?', now: clock.now() });
  assert.equal(beforeExpiry.length, 2);
  assert.equal(beforeExpiry[0].memory_id, 'mem_ttl_canary');
  assert.equal(beforeExpiry[1].kind, 'summary');
  assert.equal(beforeExpiry[1].authoritative, false);
  const before = artifacts.restore(checkpoint.artifact_id, { now: clock.now() });
  assert.equal(before.excluded.length, 0);
  assert.ok(before.records.some((record) => record.memory_id === 'mem_ttl_canary'));

  clock.advance(1); // now 15_000 = expires_at boundary
  assert.equal(store.activeFact({ ...USER, key: 'shipping_address', now: clock.now() }), null);
  // The expired source is excluded; its derived summary is no longer current either,
  // even though the sweep has not yet marked its status.
  assert.deepEqual(store.retrieve({ ...USER, query: 'What is my shipping address?', now: clock.now() }), []);
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_summary' }).status, 'active');
  // Retrieval already excludes the fact, but its status is still `active` until the sweep.
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_canary' }).status, 'active');
  // Before any sweep/tombstone, restore still excludes the TTL-expired record AND the
  // summary derived from it (source_expired cascade).
  const preSweep = artifacts.restore(checkpoint.artifact_id, { now: clock.now() });
  assert.deepEqual(preSweep.records.map((record) => record.memory_id), ['mem_keep_order']);
  assert.deepEqual(
    preSweep.excluded.map((entry) => [entry.memory_id, entry.reason]).sort(),
    [
      ['mem_ttl_canary', 'ttl_expired'],
      ['mem_ttl_summary', 'source_expired'],
    ],
  );

  // Sweep marks the expired record and its derived summary and writes tombstones.
  const swept = store.sweepExpired({ now: clock.now() });
  assert.deepEqual(swept.root_ids, ['mem_ttl_canary']);
  assert.deepEqual(swept.cascaded_summary_ids, ['mem_ttl_summary']);
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_canary' }).status, 'expired');
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_canary' }).deletion_reason, 'ttl_expired');
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_summary' }).status, 'deleted');
  assert.equal(store.getRecord({ ...USER, memory_id: 'mem_ttl_summary' }).deletion_reason, 'source_ttl_expired');
  assert.equal(store.tombstones.get('mem_ttl_canary').reason, 'ttl_expired');
  assert.deepEqual(store.sweepExpired({ now: clock.now() + 1 }).root_ids, [], 'sweep is idempotent');

  // Raw artifacts still contain the TTL canary; logical restore excludes both records.
  assert.ok(artifacts.serialize().includes(TTL_CANARY), 'raw pre-expiry artifacts still hold expired bytes');
  const afterSweep = artifacts.restore(checkpoint.artifact_id, { now: clock.now() });
  assert.deepEqual(afterSweep.records.map((record) => record.memory_id), ['mem_keep_order']);
  assert.equal(afterSweep.excluded.length, 2);

  const purge = artifacts.purgeDisposed({ now: clock.now() });
  assert.equal(purge.artifacts_rewritten, 2);
  assert.equal(purge.records_removed, 4);
  assert.equal(artifacts.serialize().includes(TTL_CANARY), false, 'purge removes expired bytes from checkpoints and backups');
  assert.equal(artifacts.getArtifact(checkpoint.artifact_id).records.length, 1);
  assert.equal(artifacts.getArtifact(backup.artifact_id).records.length, 1);
  assert.equal(artifacts.purgeDisposed({ now: clock.now() }).records_removed, 0);
});

test('user erasure: deleteUserData removes all records for one tenant/user across artifacts while other scopes survive', () => {
  const { clock, artifacts, store } = world();
  const user1 = { tenant_id: 'tenant_a', user_id: 'user_1' };
  const user2 = { tenant_id: 'tenant_a', user_id: 'user_2' };
  store.writeFact({
    ...user1, memory_id: 'u1_fact_old', key: 'shipping_address', value: 'U1-CANARY-OLD',
    authority: 'user_confirmed', provenance: { source: 'user_message', event_id: 'evt_u1_1' },
  });
  store.writeFact({
    ...user1, memory_id: 'u1_fact_new', key: 'shipping_address', value: 'U1-CANARY-NEW',
    authority: 'user_confirmed', provenance: { source: 'user_message', event_id: 'evt_u1_2' },
  });
  store.writeSummary({
    ...user1, memory_id: 'u1_summary', content: 'U1-CANARY summary', authority: 'model_inferred',
    provenance: { source: 'history_compaction', event_id: 'evt_u1_3' },
    source_memory_ids: ['u1_fact_new'],
  });
  store.writeFact({
    ...user2, memory_id: 'u2_fact', key: 'shipping_address', value: 'U2-KEEP-VALUE',
    authority: 'user_confirmed', provenance: { source: 'user_message', event_id: 'evt_u2_1' },
  });
  store.writeFact({
    tenant_id: 'tenant_b', user_id: 'user_1', memory_id: 'b1_fact', key: 'shipping_address', value: 'B1-KEEP-VALUE',
    authority: 'user_confirmed', provenance: { source: 'user_message', event_id: 'evt_b1_1' },
  });
  artifacts.createCheckpoint({ label: 'pre-erasure', records: store.snapshotRecords() });
  artifacts.createBackup({ label: 'pre-erasure backup', records: store.snapshotRecords() });
  assert.ok(artifacts.serialize().includes('U1-CANARY-NEW'));

  const erasure = store.deleteUserData({ ...user1, reason: 'user_erasure_request', now: clock.now() });
  assert.equal(erasure.deleted, true);
  assert.deepEqual(erasure.roots.sort(), ['u1_fact_new', 'u1_fact_old']);
  assert.deepEqual(erasure.cascaded_summary_ids, ['u1_summary']);
  assert.deepEqual(erasure.disposed_ids.sort(), ['u1_fact_new', 'u1_fact_old', 'u1_summary'].sort());
  assert.equal(store.recordsFor({ ...user1, includeClosed: true }).every((r) => r.status === 'deleted'), true);
  assert.equal(store.recordsFor({ ...user2, includeClosed: true }).every((r) => r.status === 'active'), true);
  assert.equal(store.getRecord({ ...user2, memory_id: 'u2_fact' }).status, 'active');
  assert.equal(store.getRecord({ tenant_id: 'tenant_b', user_id: 'user_1', memory_id: 'b1_fact' }).status, 'active');

  const purge = artifacts.purgeDisposed({ now: clock.now() });
  assert.equal(purge.records_removed, 6, '3 erased records × 2 artifacts');
  const serialized = artifacts.serialize();
  assert.equal(serialized.includes('U1-CANARY'), false);
  assert.equal(serialized.includes('U2-KEEP-VALUE'), true);
  assert.equal(serialized.includes('B1-KEEP-VALUE'), true);
  const restored = artifacts.restore(artifacts.listArtifacts()[0].artifact_id, { now: clock.now() });
  assert.deepEqual(restored.records.map((record) => record.memory_id).sort(), ['b1_fact', 'u2_fact']);
});

test('summary cascade works even when only the source was tombstoned (summary has no own tombstone in the artifact)', () => {
  const { artifacts } = world();
  const artifact = artifacts.createBackup({
    label: 'hand-built stale backup',
    records: [
      {
        memory_id: 'src_1', tenant_id: 'tenant_a', user_id: 'user_1', key: 'shipping_address',
        value: 'STALE-SOURCE', kind: 'fact', authority: 'user_confirmed', authoritative: true,
        provenance: { source: 'user_message', event_id: 'evt_1' }, status: 'active', expires_at: null,
      },
      {
        memory_id: 'sum_1', tenant_id: 'tenant_a', user_id: 'user_1', kind: 'summary',
        content: 'Derived summary', authority: 'model_inferred', authoritative: false,
        provenance: { source: 'history_compaction', event_id: 'evt_2' }, source_memory_ids: ['src_1'],
        status: 'active', expires_at: null,
      },
    ],
  });
  artifacts.recordDeletion({ memory_id: 'src_1', reason: 'user_request', at: 0 });
  const restored = artifacts.restore(artifact.artifact_id, { now: 100 });
  assert.deepEqual(restored.records, []);
  assert.deepEqual(
    restored.excluded.map((entry) => [entry.memory_id, entry.reason]).sort(),
    [
      ['src_1', 'user_request'],
      ['sum_1', 'source_tombstoned'],
    ],
  );
  const purge = artifacts.purgeDisposed({ now: 100 });
  assert.equal(purge.records_removed, 2);
  assert.equal(artifacts.serialize().includes('Derived summary'), false);
  assert.equal(artifacts.serialize().includes('STALE-SOURCE'), false);
});

test('unknown artifact and record operations are explicit errors/not-found results', () => {
  const { artifacts, store } = world();
  assert.equal(artifacts.getArtifact('snap_9999'), null);
  assert.throws(() => artifacts.restore('snap_9999'), /unknown_artifact/);
  assert.throws(() => artifacts.createCheckpoint({ label: '', records: [] }), /label/);
  assert.throws(() => artifacts.createBackup({ label: 'x', records: 'nope' }), /array/);
  const missing = store.deleteMemory('mem_missing');
  assert.equal(missing.deleted, false);
  assert.equal(missing.reason, 'not_found');
});
