import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  causalAttention,
  createKvCache,
  appendKv,
  attentionWithCache,
  causalMask,
} from '../src/attention.mjs';
import { nonCausalAttention } from '../src/broken.mjs';
import { deepCopy } from '../src/tensor.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/attention-cases.json', import.meta.url), 'utf8'));
const decodeNulls = (value) => (value === null ? -Infinity : Array.isArray(value) ? value.map(decodeNulls) : value);
const byName = (name) => fixture.cases.find((entry) => entry.name === name);
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};
const closeMatrix = (actual, expected, tolerance = 1e-9, label = 'matrix') => {
  assert.equal(actual.length, expected.length, `${label} rows`);
  actual.forEach((row, i) => {
    assert.equal(row.length, expected[i].length, `${label} row ${i} cols`);
    row.forEach((value, j) => close(value, expected[i][j], tolerance, `${label}[${i}][${j}]`));
  });
};

// Independent naive causal reference for small inputs (no stability tricks needed).
function referenceCausal(q, k, v, mask = null, queryOffset = 0) {
  const Tq = q.length;
  const d = q[0].length;
  const S = k.length;
  const output = [];
  const weights = [];
  for (let i = 0; i < Tq; i += 1) {
    const masked = [];
    for (let j = 0; j < S; j += 1) {
      let dot = 0;
      for (let c = 0; c < d; c += 1) dot += q[i][c] * k[j][c];
      const visible = j <= queryOffset + i && (mask === null || mask[i][j] === 0);
      masked.push(visible ? dot / Math.sqrt(d) : -Infinity);
    }
    const max = Math.max(...masked);
    const exps = masked.map((value) => Math.exp(value - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    const rowWeights = exps.map((value) => value / sum);
    weights.push(rowWeights);
    output.push(v[0].map((_, c) => v.reduce((total, vRow, j) => total + rowWeights[j] * vRow[c], 0)));
  }
  return { output, weights };
}

test('hand-worked d=1 causal attention matches the derived values and reference', () => {
  const hand = byName('hand-d1');
  const result = causalAttention(hand.q, hand.k, hand.v);
  closeMatrix(result.output, hand.expected.output, 1e-9, 'hand output');
  closeMatrix(result.weights, hand.expected.weights, 1e-9, 'hand weights');
  // Row 0 sees only key 0 -> output 10 with weight 1.
  assert.deepEqual(result.weights[0], [1, 0, 0]);
  assert.equal(result.output[0][0], 10);
  // Row 1 sees keys 0-1: weights [1/(1+e), e/(1+e), 0]; output 10*(1+2e)/(1+e).
  close(result.weights[1][0], 1 / (1 + Math.E), 1e-12);
  close(result.weights[1][1], Math.E / (1 + Math.E), 1e-12);
  close(result.output[1][0], (10 * (1 + 2 * Math.E)) / (1 + Math.E), 1e-9);
  close(result.output[1][0], 17.3105857863, 1e-9);
  assert.equal(result.weights[1][2], 0, 'future key 2 has weight 0');
  assert.equal(result.keyCount, 3);
  assert.deepEqual(result.rawScores[0], [1, 2, 3]);
  // Independent reference agrees.
  const ref = referenceCausal(hand.q, hand.k, hand.v);
  closeMatrix(result.output, ref.output, 1e-12, 'reference output');
  closeMatrix(result.weights, ref.weights, 1e-12, 'reference weights');
});

test('scaled d=2 causal attention matches fixture and independent reference', () => {
  const c = byName('scaled-d2');
  const result = causalAttention(c.q, c.k, c.v);
  closeMatrix(result.output, c.expected.output, 1e-9, 'scaled output');
  closeMatrix(result.weights, c.expected.weights, 1e-9, 'scaled weights');
  const ref = referenceCausal(c.q, c.k, c.v);
  closeMatrix(result.output, ref.output, 1e-12, 'reference output');
  closeMatrix(result.weights, ref.weights, 1e-12, 'reference weights');
  // Row 0 attends only to key 0 -> output is V[0].
  assert.deepEqual(result.output[0], [1, 2]);
  assert.equal(result.weights[0][1], 0);
  assert.equal(result.weights[0][2], 0);
  // Every unmasked row sums to 1.
  for (const row of result.weights) close(row.reduce((a, b) => a + b, 0), 1, 1e-12);
});

test('additive padding masks hide keys: masked weights are 0 and masked values do not affect outputs', () => {
  const c = byName('padding-mask-column');
  const mask = decodeNulls(c.mask);
  const result = causalAttention(c.q, c.k, c.v, { mask });
  closeMatrix(result.output, c.expected.output, 1e-9, 'masked output');
  closeMatrix(result.weights, c.expected.weights, 1e-9, 'masked weights');
  for (let i = 0; i < result.weights.length; i += 1) {
    assert.equal(result.weights[i][2], 0, `row ${i}: masked key 2 weight is exactly 0`);
    close(result.weights[i].reduce((a, b) => a + b, 0), 1, 1e-12);
  }
  // Changing V for the masked key must not change any output.
  for (let t = 0; t < 5; t += 1) {
    const vPerturbed = c.v.map((row, index) => (index === 2 ? [t * 100, -t * 37] : row));
    const perturbed = causalAttention(c.q, c.k, vPerturbed, { mask });
    closeMatrix(perturbed.output, result.output, 1e-15, `masked V perturbation ${t}`);
  }
  // A query row whose causal+padding visible set is empty raises instead of returning NaNs.
  const fullyMasked = [[-Infinity, -Infinity, -Infinity], [0, 0, 0], [0, 0, 0]];
  assert.throws(() => causalAttention(c.q, c.k, c.v, { mask: fullyMasked }), /at least one finite logit/);
});

test('queryOffset aligns queries to absolute positions for decode-style attention', () => {
  const c = byName('offset-decode');
  const result = causalAttention(c.q, c.k, c.v, { queryOffset: c.queryOffset });
  closeMatrix(result.output, c.expected.output, 1e-9, 'offset output');
  closeMatrix(result.weights, c.expected.weights, 1e-9, 'offset weights');
  const ref = referenceCausal(c.q, c.k, c.v, null, c.queryOffset);
  closeMatrix(result.output, ref.output, 1e-12);
  // Query 0 at absolute position 1 sees keys 0-1 (not key 2); query 1 at position 2 sees all 3.
  assert.deepEqual(result.weights.map((row) => row.map((w) => (w > 0 ? 1 : 0))), [
    [1, 1, 0],
    [1, 1, 1],
  ]);
  assert.deepEqual(causalMask(2, 3, 1), [
    [0, 0, -Infinity],
    [0, 0, 0],
  ]);
});

test('causal attention does not leak future tokens, while the deliberately non-causal variant does', () => {
  const c = byName('scaled-d2');
  const q = c.q;
  const k = c.k;
  const v = c.v;
  // Perturb only future positions 2+ (query 0 sees key 0; query 1 sees keys 0-1).
  const futureK = k.map((row, index) => (index >= 2 ? [row[0] * 3, row[1] * -3] : row));
  const futureV = v.map((row, index) => (index >= 2 ? [row[0] + 100, row[1] - 100] : row));
  const causalOriginal = causalAttention(q, k, v);
  const causalPerturbed = causalAttention(q, futureK, futureV);
  closeMatrix(causalPerturbed.output.slice(0, 2), causalOriginal.output.slice(0, 2), 1e-15, 'causal rows 0-1 stable under future perturbation');
  assert.equal(causalOriginal.weights[0][1], 0, 'causal query 0 does not see key 1');
  assert.equal(causalOriginal.weights[0][2], 0, 'causal query 0 does not see key 2');
  assert.ok(Math.abs(causalPerturbed.output[2][0] - causalOriginal.output[2][0]) > 1e-6, 'query 2 sees its own future key 2 and changes');
  // The non-causal variant spreads every query over every key, so query row 0 changes under the same perturbation.
  const nonCausalOriginal = nonCausalAttention(q, k, v);
  const nonCausalPerturbed = nonCausalAttention(q, futureK, futureV);
  assert.ok(nonCausalOriginal.weights[0][1] > 0, 'non-causal query 0 sees key 1');
  assert.ok(nonCausalOriginal.weights[0][2] > 0, 'non-causal query 0 sees key 2');
  const row0Unchanged = nonCausalOriginal.output[0].every((value, i) => Math.abs(value - nonCausalPerturbed.output[0][i]) < 1e-12);
  assert.equal(row0Unchanged, false, 'non-causal attention leaks future values into query row 0');
});

test('KV cache reuse: prefill + one-token decode steps equal full causal attention', () => {
  const kv = fixture.kvReuse;
  const full = causalAttention(kv.q, kv.k, kv.v);
  closeMatrix(full.output, kv.expectedOutput, 1e-9, 'full output');
  closeMatrix(full.weights, kv.expectedWeights, 1e-9, 'full weights');
  let cache = createKvCache({ d: 2, dv: 2 });
  assert.equal(cache.length, 0);
  cache = appendKv(cache, kv.k.slice(0, kv.prefillTokens), kv.v.slice(0, kv.prefillTokens));
  assert.equal(cache.length, 2);
  const prefill = attentionWithCache(kv.q.slice(0, kv.prefillTokens), cache, { queryOffset: 0 });
  assert.equal(prefill.keyCount, 2, 'prefill reads 2 cached keys');
  const outputs = [...prefill.output];
  const keyCounts = [prefill.keyCount];
  for (let i = kv.prefillTokens; i < kv.q.length; i += 1) {
    cache = appendKv(cache, [kv.k[i]], [kv.v[i]]);
    const step = attentionWithCache([kv.q[i]], cache, { queryOffset: i });
    assert.equal(step.keyCount, i + 1, `decode step ${i} reads ${i + 1} cached key rows`);
    assert.equal(cache.length, i + 1, 'cache grows by one row per token');
    assert.equal(step.weights[0].length, i + 1, 'new query attends over all cached keys');
    outputs.push(step.output[0]);
    keyCounts.push(step.keyCount);
  }
  assert.deepEqual(keyCounts, kv.expectedKeyCounts);
  closeMatrix(outputs, full.output, 1e-12, 'incremental vs full output');
  closeMatrix(outputs, kv.expectedOutput, 1e-9, 'incremental vs fixture');
  // The final cache holds exactly the full K/V rows once, in order.
  assert.deepEqual(cache.keys, kv.k);
  assert.deepEqual(cache.values, kv.v);
  // No past K/V rows were recomputed: cache length equals total tokens, and each
  // step's keyCount equals the number of cached rows read (sum 2+3+4=9 reads over 4 tokens).
  assert.equal(cache.length, kv.q.length);
  assert.deepEqual(keyCounts, [2, 3, 4]);
});

test('appendKv is functional: it does not mutate the old cache or caller arrays, and validates shapes', () => {
  let cache = createKvCache({ d: 2, dv: 2 });
  const k1 = [[1, 0]];
  const v1 = [[2, -1]];
  const before = deepCopy(cache);
  const cache1 = appendKv(cache, k1, v1);
  assert.deepEqual(cache, before, 'old cache unchanged');
  assert.equal(cache1.length, 1);
  k1[0][0] = 999;
  v1[0][0] = 999;
  assert.deepEqual(cache1.keys, [[1, 0]], 'appendKv copies rows, so later mutation of inputs cannot corrupt the cache');
  assert.deepEqual(cache1.values, [[2, -1]]);
  const cache2 = appendKv(cache1, [[0, 1]], [[3, 4]]);
  assert.equal(cache1.length, 1, 'append does not mutate its input cache');
  assert.equal(cache2.length, 2);
  assert.deepEqual(cache2.keys, [[1, 0], [0, 1]]);
  // Shape/width validation.
  assert.throws(() => appendKv(cache2, [[1, 2, 3]], [[0, 0]]), /kNew rows must have width 2/);
  assert.throws(() => appendKv(cache2, [[1, 2]], [[0, 0], [0, 0]]), /vNew must have 1 rows/);
  assert.throws(() => appendKv(cache2, [[1, 2]], [[0, 0, 0]]), /vNew rows must have width 2/);
  assert.throws(() => appendKv(cache2, [], []), /non-empty 2-D/);
  assert.throws(() => appendKv(cache2, [[1, NaN]], [[0, 0]]), /finite numbers/);
  assert.throws(() => appendKv(null, [[1, 2]], [[0, 0]]), /cache must be/);
  assert.throws(() => createKvCache({ d: 0, dv: 2 }), /d must be a positive integer/);
  assert.throws(() => createKvCache({ d: 2, dv: 1.5 }), /dv must be a positive integer/);
});

test('attention rejects shape, mask, queryOffset, and overflow errors explicitly', () => {
  const q = [[1, 0], [0, 1]];
  const k = [[1, 0], [0, 1], [1, 1]];
  const v = [[1, 2], [3, 4], [5, 6]];
  assert.throws(() => causalAttention([[1]], [[1, 2]], [[1]]), /k must have the same feature width as q/);
  assert.throws(() => causalAttention(q, k, [[1, 2], [3, 4]]), /v must have 3 rows/);
  assert.throws(() => causalAttention([], k, v), /q must be a non-empty 2-D array/);
  assert.throws(() => causalAttention(q, k, v, { queryOffset: 2 }), /need S >= queryOffset \+ Tq/);
  assert.throws(() => causalAttention(q, k, v, { queryOffset: -1 }), /queryOffset/);
  assert.throws(() => causalAttention(q, k, v, { mask: [[0, 0], [0, 0]] }), /mask must have shape \[2, 3\]/);
  assert.throws(() => causalAttention(q, k, v, { mask: [[0, 0, 0]] }), /mask must have shape \[2, 3\]/);
  assert.throws(() => causalAttention(q, k, v, { mask: [[true, true, true], [true, true, true]] }), /entries must be numbers/);
  assert.throws(() => causalAttention(q, k, v, { mask: [[0, 0, Infinity], [0, 0, 0]] }), /only 0 or -Infinity/);
  assert.throws(() => causalAttention(q, k, v, { mask: [[0, 0, -1], [0, 0, 0]] }), /only 0 or -Infinity/);
  assert.throws(() => causalAttention([[1, 0], [0, NaN]], k, v), /finite numbers/);
  // Raw score overflow is not mistaken for a mask; it raises.
  const huge = [[1e200, 0], [0, 1e200]];
  const hugeK = [[1e200, 0], [0, 1e200], [1, 1]];
  assert.throws(() => causalAttention(huge, hugeK, v), /overflow|score|finite/);
});

test('attentionWithCache validates cache state and query ranges', () => {
  const q = [[1, 0]];
  const empty = createKvCache({ d: 2, dv: 2 });
  assert.throws(() => attentionWithCache(q, empty), /cache is empty/);
  let cache = appendKv(empty, [[1, 0]], [[2, -1]]);
  assert.throws(() => attentionWithCache(q, cache, { queryOffset: 1 }), /need S >= queryOffset \+ Tq/);
  assert.throws(() => attentionWithCache(q, { keys: [[1, 0]], values: [] }, {}), /inconsistent/);
  assert.throws(() => attentionWithCache(q, null), /cache must come from/);
  // Two cached rows; query at absolute position 1 with an additive mask that hides key 1.
  cache = appendKv(cache, [[0, 1]], [[4, 5]]);
  const padded = [[0, -Infinity]];
  const result = attentionWithCache(q, cache, { queryOffset: 1, mask: padded });
  assert.equal(result.keyCount, 2);
  assert.deepEqual(result.weights[0], [1, 0]);
  assert.deepEqual(result.output[0], [2, -1]);
  // Without the padding mask the same query sees both keys.
  const unmasked = attentionWithCache(q, cache, { queryOffset: 1 });
  assert.equal(unmasked.keyCount, 2);
  // scale = sqrt(d) = sqrt(2): scores for q=[1,0] are 1/sqrt(2) (key 0) and 0 (key 1).
  const scaled = 1 / Math.sqrt(2);
  close(unmasked.weights[0][0], 1 / (1 + Math.exp(-scaled)), 1e-12);
  close(unmasked.weights[0][1], Math.exp(-scaled) / (1 + Math.exp(-scaled)), 1e-12);
});
