import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheKey, MemoryCache } from '../src/cache.mjs';
import { NaiveMemoryCache, naiveCacheKey } from '../src/naive-baseline.mjs';
import { SimClock } from '../src/clock.mjs';
import { MemoryStore } from '../src/memory.mjs';

const PARAMS = {
  tenant_id: 'tenant_a',
  user_id: 'user_1',
  namespaces: 'answer',
  prompt_version: 'prompt-v3',
  memory_version: 1,
  query: 'What is my shipping address?',
};

test('cacheKey includes every scoping/version field and is stable for identical inputs', () => {
  const key = cacheKey(PARAMS);
  assert.match(key, /^ck1_[0-9a-f]{64}$/);
  assert.equal(cacheKey({ ...PARAMS }), key);
  const variants = [
    ['tenant_id', 'tenant_b'],
    ['user_id', 'user_2'],
    ['namespaces', 'summary'],
    ['prompt_version', 'prompt-v4'],
    ['memory_version', 2],
    ['query', 'What is my order ID?'],
  ];
  for (const [field, value] of variants) {
    const other = cacheKey({ ...PARAMS, [field]: value });
    assert.notEqual(other, key, `changing ${field} must change the key`);
  }
  assert.throws(() => cacheKey({ ...PARAMS, tenant_id: '' }), /tenant_id required/);
  assert.throws(() => cacheKey({ ...PARAMS, user_id: '' }), /user_id required/);
  assert.throws(() => cacheKey({ ...PARAMS, namespaces: '' }), /namespaces required/);
  assert.throws(() => cacheKey({ ...PARAMS, prompt_version: '' }), /prompt_version required/);
  assert.throws(() => cacheKey({ ...PARAMS, memory_version: -1 }), /memory_version/);
  assert.throws(() => cacheKey({ ...PARAMS, memory_version: 1.5 }), /memory_version/);
  assert.throws(() => cacheKey({ ...PARAMS, query: 7 }), /query must be a string/);
});

test('length-prefixed field encoding avoids the concatenation collision the naive key has', () => {
  const left = { tenant_id: 'a:b', user_id: 'c', query: 'q' };
  const right = { tenant_id: 'a', user_id: 'b:c', query: 'q' };
  // Naive raw colon concatenation collapses two distinct tenant/user boundaries.
  assert.equal(naiveCacheKey(left), naiveCacheKey(right));
  assert.equal(naiveCacheKey(left), 'a:b:c:q');
  // The reference key keeps them distinct even with delimiter-heavy values.
  const k1 = cacheKey({ ...left, namespaces: 'answer', prompt_version: 'v1', memory_version: 0 });
  const k2 = cacheKey({ ...right, namespaces: 'answer', prompt_version: 'v1', memory_version: 0 });
  assert.notEqual(k1, k2);
  // Also distinguish values where separators could shift length boundaries.
  const k3 = cacheKey({ ...PARAMS, query: 'a|b:12:c' });
  const k4 = cacheKey({ ...PARAMS, query: 'a|b:1' });
  assert.notEqual(k3, k4);
  // Different namespace with delimiter-like text cannot collide either.
  assert.notEqual(
    cacheKey({ ...PARAMS, namespaces: 'answer:tenant' }),
    cacheKey({ ...PARAMS, namespaces: 'answer', query: 'tenant:' + PARAMS.query }),
  );
});

test('MemoryCache: tenants and users are isolated even for byte-identical queries', () => {
  const clock = new SimClock(1_000);
  const cache = new MemoryCache({ clock: () => clock.now() });
  const a = { ...PARAMS, tenant_id: 'tenant_a', user_id: 'user_1', memory_version: 0 };
  assert.deepEqual(cache.get(a), { hit: false, key: cacheKey(a) });
  cache.set(a, '48 New Harbor Lane');
  assert.equal(cache.get(a).hit, true);
  assert.equal(cache.get(a).value, '48 New Harbor Lane');
  assert.equal(cache.get(a).stored_at, 1_000);
  // Same query, other tenant: MISS, not tenant A's cached answer.
  const b = { ...PARAMS, tenant_id: 'tenant_b', user_id: 'user_1', memory_version: 0 };
  assert.equal(cache.get(b).hit, false);
  cache.set(b, '2 Tenant B Way');
  // Same tenant, other user: MISS.
  const aUser2 = { ...PARAMS, tenant_id: 'tenant_a', user_id: 'user_2', memory_version: 0 };
  assert.equal(cache.get(aUser2).hit, false);
  cache.set(aUser2, '3 Tenant A User 2 Way');
  assert.equal(cache.get(a).value, '48 New Harbor Lane');
  assert.equal(cache.get(b).value, '2 Tenant B Way');
  assert.equal(cache.get(aUser2).value, '3 Tenant A User 2 Way');
  assert.equal(cache.hits, 6);
  assert.equal(cache.misses, 3);
  assert.equal(cache.sets, 3);
  assert.equal(cache.entries.size, 3);
});

test('prompt version and memory version are part of the key: supersession or deletion forces a miss', () => {
  const clock = new SimClock(20_000);
  const store = new MemoryStore({ clock: () => clock.now() });
  const cache = new MemoryCache({ clock: () => clock.now() });
  const USER = { tenant_id: 'tenant_a', user_id: 'user_1' };
  const base = {
    tenant_id: USER.tenant_id,
    user_id: USER.user_id,
    namespaces: 'answer',
    prompt_version: 'prompt-v3',
    query: 'What is my shipping address?',
  };
  const oldFact = store.writeFact({
    ...USER, key: 'shipping_address', value: '12 Old Mill Road', authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s1_1' }, now: clock.now(),
  });
  void oldFact;
  const params1 = { ...base, memory_version: store.version };
  assert.equal(cache.get(params1).hit, false);
  cache.set(params1, '12 Old Mill Road');
  assert.equal(cache.get(params1).value, '12 Old Mill Road');

  // Supersession bumps the memory version; a caller using the current version gets a new key.
  clock.advance(100);
  store.writeFact({
    ...USER, key: 'shipping_address', value: '48 New Harbor Lane', authority: 'user_confirmed',
    provenance: { source: 'user_message', event_id: 'evt_s3_1' }, now: clock.now(),
  });
  const params2 = { ...base, memory_version: store.version };
  assert.notEqual(cacheKey(params1), cacheKey(params2));
  assert.equal(cache.get(params2).hit, false, 'the new memory version cannot reuse the old answer');
  cache.set(params2, '48 New Harbor Lane');
  assert.equal(cache.get(params2).value, '48 New Harbor Lane');
  assert.equal(cache.get(params1).value, '12 Old Mill Road', 'old-version entry is unreachable with the current version');

  // Deleting the active fact bumps the version again.
  const active = store.activeFact({ ...USER, key: 'shipping_address', now: clock.now() });
  clock.advance(100);
  store.deleteMemory(active.memory_id, { now: clock.now() });
  const params3 = { ...base, memory_version: store.version };
  assert.notEqual(cacheKey(params1), cacheKey(params3));
  assert.notEqual(cacheKey(params2), cacheKey(params3));
  assert.equal(cache.get(params3).hit, false);
  // Prompt version changes also miss, independent of memory state.
  assert.equal(cache.get({ ...params3, prompt_version: 'prompt-v4' }).hit, false);
  // No collision between the prompt-version keys.
  assert.notEqual(cacheKey({ ...params3, prompt_version: 'prompt-v4' }), cacheKey(params3));
});

test('cache invalidation is scoped to one user or one tenant; eviction is bounded by maxEntries', () => {
  const clock = new SimClock(5_000);
  const cache = new MemoryCache({ clock: () => clock.now(), maxEntries: 3 });
  const mk = (tenant, user, query) => ({
    tenant_id: tenant, user_id: user, namespaces: 'answer', prompt_version: 'v1', memory_version: 0, query,
  });
  cache.set(mk('tenant_a', 'user_1', 'q1'), 'a1');
  cache.set(mk('tenant_a', 'user_1', 'q2'), 'a2');
  cache.set(mk('tenant_a', 'user_2', 'q1'), 'a-u2');
  cache.set(mk('tenant_b', 'user_1', 'q1'), 'b1'); // evicts the oldest entry (a1)
  assert.equal(cache.evictions, 1);
  assert.equal(cache.entries.size, 3);
  assert.equal(cache.get(mk('tenant_a', 'user_1', 'q1')).hit, false);
  assert.equal(cache.get(mk('tenant_a', 'user_1', 'q2')).hit, true);
  assert.equal(cache.get(mk('tenant_a', 'user_2', 'q1')).hit, true);
  assert.equal(cache.get(mk('tenant_b', 'user_1', 'q1')).hit, true);

  assert.equal(cache.invalidateUser('tenant_a', 'user_1'), 1);
  assert.equal(cache.get(mk('tenant_a', 'user_1', 'q2')).hit, false);
  assert.equal(cache.get(mk('tenant_a', 'user_2', 'q1')).hit, true, 'other user in the same tenant survives');
  assert.equal(cache.get(mk('tenant_b', 'user_1', 'q1')).hit, true);

  cache.set(mk('tenant_b', 'user_2', 'q2'), 'b2');
  assert.equal(cache.invalidateTenant('tenant_b'), 2);
  assert.equal(cache.get(mk('tenant_b', 'user_1', 'q1')).hit, false);
  assert.equal(cache.get(mk('tenant_b', 'user_2', 'q2')).hit, false);
  assert.equal(cache.get(mk('tenant_a', 'user_2', 'q1')).hit, true, 'other tenants survive tenant invalidation');
  cache.clear();
  assert.equal(cache.entries.size, 0);
  assert.throws(() => new MemoryCache({ maxEntries: 0 }), /positive/);
});

test('naive cache is vulnerable: query-only key leaks tenant A answer to tenant B and cannot invalidate one tenant', () => {
  const clock = new SimClock(1_000);
  const naive = new NaiveMemoryCache();
  const reference = new MemoryCache({ clock: () => clock.now() });
  const query = 'What is my shipping address?';
  const a = { tenant_id: 'tenant_a', user_id: 'user_1', namespaces: 'answer', prompt_version: 'v1', memory_version: 0, query };
  const b = { tenant_id: 'tenant_b', user_id: 'user_1', namespaces: 'answer', prompt_version: 'v1', memory_version: 0, query };
  assert.deepEqual(naive.set(a, '1 Tenant A Way'), { key: query });
  // Tenant B asks the same query and receives tenant A's answer from the naive cache.
  assert.deepEqual(naive.get(b), { hit: true, value: '1 Tenant A Way' });
  naive.set(b, '2 Tenant B Way');
  // Tenant A now receives B's answer: no isolation in either direction.
  assert.deepEqual(naive.get(a), { hit: true, value: '2 Tenant B Way' });
  // Reference cache keeps both answers separate.
  reference.set(a, '1 Tenant A Way');
  reference.set(b, '2 Tenant B Way');
  assert.equal(reference.get(a).value, '1 Tenant A Way');
  assert.equal(reference.get(b).value, '2 Tenant B Way');
  // Naive invalidation wipes the shared bucket and reports nothing useful.
  assert.equal(naive.invalidateTenant('tenant_a'), 0);
  assert.deepEqual(naive.get(a), { hit: false });
  assert.deepEqual(naive.get(b), { hit: false });
});
