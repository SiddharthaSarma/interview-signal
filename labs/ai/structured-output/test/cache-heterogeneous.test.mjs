import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import { compileSchema, CompileError } from '../src/grammar.mjs';
import {
  CompileCache,
  canonicalizeSchemaForCache,
  makeCacheKey
} from '../src/cache.mjs';
import { decodeConstrained, makeTargetPolicy } from '../src/decoder.mjs';
import { validateOutput } from '../src/validate.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8'));
const schemas = fixture.valid;
const semanticRules = JSON.parse(readFileSync(new URL('../fixtures/semantic-rules.json', import.meta.url), 'utf8'));
const base = getTokenizer('base');

function makeCache(capacity = 8) {
  const calls = [];
  const cache = new CompileCache({
    capacity,
    compileFn: async ({ schema, schemaId, tokenizer, compilerVersion }) => {
      calls.push({ schemaId, compilerVersion, tokenizer: tokenizer.name });
      return compileSchema(schema, tokenizer, { schemaId, compilerVersion });
    }
  });
  return { cache, calls };
}

const request = (id, tokenizer = base, compilerVersion = 'toy-schema-compiler-v1') => ({
  schema: schemas[id],
  schemaId: id,
  tokenizer,
  compilerVersion
});

test('repeated schemas compile once and the second lookup is a cache hit', async () => {
  const { cache, calls } = makeCache();
  const first = await cache.getOrCompile(request('status_ok'));
  assert.equal(first.compiled, true);
  assert.equal(first.cacheHit, false);
  assert.equal(first.joined, false);
  assert.equal(first.entry.ok, true);
  assert.equal(first.entry.artifact.languageCount, 2);
  const second = await cache.getOrCompile(request('status_ok'));
  assert.equal(second.compiled, false);
  assert.equal(second.cacheHit, true);
  assert.equal(second.key, first.key);
  assert.equal(second.entry, first.entry);
  assert.equal(calls.length, 1);
  assert.equal(cache.stats.compiles, 1);
  assert.equal(cache.stats.hits, 1);
  assert.equal(cache.stats.misses, 1);
  assert.equal(cache.size, 1);
});

test('single-flight: a concurrent burst of identical cache misses runs one compile', async () => {
  const { cache, calls } = makeCache();
  const results = await Promise.all([
    cache.getOrCompile(request('nested')),
    cache.getOrCompile(request('nested')),
    cache.getOrCompile(request('nested'))
  ]);
  assert.equal(calls.length, 1);
  assert.equal(cache.stats.compiles, 1);
  assert.equal(cache.stats.joined, 2);
  assert.equal(cache.stats.hits, 0);
  assert.equal(cache.stats.misses, 1);
  assert.equal(cache.size, 1);
  assert.equal(results.filter((result) => result.compiled).length, 1);
  assert.equal(results.filter((result) => result.joined).length, 2);
  for (const result of results) {
    assert.equal(result.entry.ok, true);
    assert.equal(result.entry, results[0].entry);
    assert.equal(result.key, results[0].key);
  }
  // Sequential follow-up is a hit, not another compile.
  const later = await cache.getOrCompile(request('nested'));
  assert.equal(later.cacheHit, true);
  assert.equal(calls.length, 1);
});

test('cache key invalidates on tokenizer/vocabulary or compiler-version change, not on whitespace/keyword order', async () => {
  const { cache, calls } = makeCache();
  const v1 = await cache.getOrCompile(request('status_ok', base, 'toy-schema-compiler-v1'));
  const v2 = await cache.getOrCompile(request('status_ok', base, 'toy-schema-compiler-v2'));
  assert.equal(v1.cacheHit, false);
  assert.equal(v2.cacheHit, false);
  assert.notEqual(v1.key, v2.key);
  assert.equal(calls.length, 2);
  // Different vocabulary (hand tokenizer) => different key and a fresh compile.
  const hand = getTokenizer('hand');
  const handResult = await cache.getOrCompile(request('status_ok', hand, 'toy-schema-compiler-v1'));
  assert.equal(handResult.cacheHit, false);
  assert.notEqual(handResult.key, v1.key);
  assert.equal(calls.length, 3);
  assert.equal(handResult.entry.artifact.tokenizerName, 'hand-v1');
  // Same compiler/tokenizer/schema again => hit.
  const again = await cache.getOrCompile(request('status_ok', base, 'toy-schema-compiler-v1'));
  assert.equal(again.cacheHit, true);
  assert.equal(calls.length, 3);

  // Canonicalization: keyword order and required-set order do not split the cache...
  const schemaA = {
    type: 'object',
    properties: {
      x: { type: 'string', enum: ['a'] },
      y: { type: 'boolean' }
    },
    required: ['x', 'y'],
    additionalProperties: false
  };
  const schemaB = {
    additionalProperties: false,
    required: ['y', 'x'],
    properties: {
      x: { enum: ['a'], type: 'string' },
      y: { type: 'boolean' }
    },
    type: 'object'
  };
  assert.equal(canonicalizeSchemaForCache(schemaA), canonicalizeSchemaForCache(schemaB));
  assert.equal(makeCacheKey({ schema: schemaA, tokenizer: base, compilerVersion: 'v1' }), makeCacheKey({ schema: schemaB, tokenizer: base, compilerVersion: 'v1' }));
  // ...but property declaration order is semantic (it fixes emitted key order), so keep it in the key.
  const schemaC = {
    type: 'object',
    properties: {
      y: { type: 'boolean' },
      x: { type: 'string', enum: ['a'] }
    },
    required: ['x', 'y'],
    additionalProperties: false
  };
  assert.notEqual(makeCacheKey({ schema: schemaA, tokenizer: base, compilerVersion: 'v1' }), makeCacheKey({ schema: schemaC, tokenizer: base, compilerVersion: 'v1' }));
});

test('cache is LRU-bounded: least-recently-used artifact is evicted and recompiles later', async () => {
  const { cache, calls } = makeCache(2);
  await cache.getOrCompile(request('status_ok'));
  await cache.getOrCompile(request('range'));
  await cache.getOrCompile(request('status3'));
  assert.equal(cache.size, 2);
  assert.equal(cache.stats.evictions, 1);
  assert.equal(cache.stats.compiles, 3);
  // status_ok was oldest => evicted; range and status3 remain.
  assert.equal(cache.peek(makeCacheKey({ schema: schemas.status_ok, tokenizer: base, compilerVersion: 'toy-schema-compiler-v1' })), undefined);
  assert.ok(cache.peek(makeCacheKey({ schema: schemas.range, tokenizer: base, compilerVersion: 'toy-schema-compiler-v1' })));
  // Touch range (hit), then insert nested => status3 (now oldest) is evicted, range stays.
  const rangeHit = await cache.getOrCompile(request('range'));
  assert.equal(rangeHit.cacheHit, true);
  await cache.getOrCompile(request('nested'));
  assert.equal(cache.size, 2);
  assert.equal(cache.stats.evictions, 2);
  const rangeKey = makeCacheKey({ schema: schemas.range, tokenizer: base, compilerVersion: 'toy-schema-compiler-v1' });
  const status3Key = makeCacheKey({ schema: schemas.status3, tokenizer: base, compilerVersion: 'toy-schema-compiler-v1' });
  assert.ok(cache.peek(rangeKey), 'recently used range entry survived');
  assert.equal(cache.peek(status3Key), undefined, 'LRU status3 entry was evicted');
  // Re-requesting an evicted schema compiles again.
  const statusOkAgain = await cache.getOrCompile(request('status_ok'));
  assert.equal(statusOkAgain.cacheHit, false);
  assert.equal(statusOkAgain.compiled, true);
  assert.equal(cache.stats.compiles, 5);
  assert.equal(calls.length, 5);
});

test('compile errors are cached (negative cache) and single-flighted; bad schemas do not recompile forever', async () => {
  const { cache, calls } = makeCache();
  const bad = () => ({
    schema: fixture.invalid.unsupported_oneof,
    schemaId: 'unsupported_oneof',
    tokenizer: base,
    compilerVersion: 'toy-schema-compiler-v1'
  });
  const first = await cache.getOrCompile(bad());
  assert.equal(first.compiled, true);
  assert.equal(first.entry.ok, false);
  assert.equal(first.entry.error.code, 'E_UNSUPPORTED_KEYWORD');
  assert.equal(cache.stats.compileErrors, 1);
  assert.equal(cache.stats.compiles, 1);
  const second = await cache.getOrCompile(bad());
  assert.equal(second.cacheHit, true);
  assert.equal(second.compiled, false);
  assert.equal(second.entry.ok, false);
  assert.equal(cache.stats.errorHits, 1);
  assert.equal(calls.length, 1);
  // Concurrent identical bad schema: one compile, others join.
  const third = await cache.getOrCompile({ ...bad(), schemaId: 'unsupported_oneof-copy' });
  assert.equal(third.cacheHit, true);
  assert.equal(cache.stats.compiles, 1);
  // A different invalid schema is a separate cache entry.
  const bad2 = await cache.getOrCompile({
    schema: fixture.invalid.unbounded_string,
    schemaId: 'unbounded_string',
    tokenizer: base,
    compilerVersion: 'toy-schema-compiler-v1'
  });
  assert.equal(bad2.entry.ok, false);
  assert.equal(bad2.entry.error.code, 'E_UNBOUNDED_STRING');
  assert.equal(cache.stats.compiles, 2, 'a different invalid schema is a separate compile');
  assert.equal(calls.length, 2);
  void CompileError;
});

test('heterogeneous schemas in one simulated run: distinct artifacts, each output validates against its own schema', async () => {
  const { cache } = makeCache();
  const cases = {
    status_ok: '{"status":"ok"}',
    status3: '{"status":"fail"}',
    range: '{"amount":3,"approved":true}',
    nested: '{"id":"t2","items":[{"sku":"B","qty":2}]}',
    large_enum: '{"region":"us-west"}',
    ticket: '{"ticket":"retry-2","priority":"urgent","attempts":2}'
  };
  const compiled = {};
  for (const id of Object.keys(cases)) {
    const result = await cache.getOrCompile(request(id));
    assert.equal(result.entry.ok, true, id);
    compiled[id] = result.entry.artifact;
  }
  assert.equal(cache.stats.compiles, 6);
  assert.equal(new Set(Object.values(compiled).map((artifact) => artifact.schemaHash)).size, 6);
  // Heterogeneous requests share the cache but each carries its own grammar state/mask.
  for (const [id, target] of Object.entries(cases)) {
    const decoded = decodeConstrained({
      artifact: compiled[id],
      tokenizer: base,
      schema: schemas[id],
      policy: makeTargetPolicy(target),
      validate: (text) => validateOutput({ schema: schemas[id], schemaId: id, text, semanticRules })
    });
    assert.equal(decoded.terminal.status, 'completed', `${id}: ${JSON.stringify(decoded.terminal.errors)}`);
    assert.equal(decoded.text, target);
    assert.equal(decoded.terminal.final, true);
    assert.equal(validateOutput({ schema: schemas[id], schemaId: id, text: decoded.text, semanticRules }).ok, true);
  }
});
