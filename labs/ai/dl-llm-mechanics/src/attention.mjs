// Causal scaled dot-product attention with KV-cache reuse (single head).
//
// Shapes and masks:
//   - q: [Tq, d] finite float64; k: [S, d] finite; v: [S, dv] finite;
//   - query rows sit at absolute positions queryOffset .. queryOffset+Tq-1;
//     query i may attend to key j iff j <= queryOffset + i (causal) and
//     j < S; requires S >= queryOffset + Tq;
//   - optional additive padding mask: [Tq, S] with entries 0 (allowed) or
//     -Infinity (masked); it is combined with the causal mask (both must allow
//     a key for it to be visible). Boolean masks, +Infinity, NaN, and other
//     values are rejected by `assertAdditiveMask`;
//   - scores are q.k / sqrt(d); if a raw score overflows to ±Infinity the call
//     raises (do not mistake overflow for a -Infinity mask);
//   - attention weights are row-wise softmax over visible keys; masked weights
//     are exactly 0; every query row needs at least one visible key, otherwise
//     softmax raises rather than returning NaNs.
//
// KV cache:
//   - createKvCache({d, dv}) -> {d, dv, keys: [], values: [], length: 0};
//   - appendKv(cache, kNew, vNew) validates shapes and returns a NEW cache with
//     the new key/value rows appended (inputs and prior cache are not mutated);
//   - attentionWithCache(q, cache, {queryOffset, mask}) runs causal attention
//     against the cached rows and reports `keyCount = cache.length`: the number
//     of cached key rows read for this step. Past keys are reused, never
//     recomputed; the cache stores K/V rows once.
//
// Equivalence: prefilling the cache with a prompt's K/V and then appending one
// token's K/V per decode step, querying with the matching query row, produces
// the same output as one full causal attention call over the whole sequence.
// Attention still reads O(t) cached keys per new query; KV reuse avoids
// recomputing/re-projecting past K/V, not the O(t) read. See KNOWN_ANSWERS.md
// for the worked d=1 known-answer and KV-memory arithmetic.

import { assertFiniteNumbers, assertShape, assertAdditiveMask, causalMask } from './tensor.mjs';
import { softmax } from './softmax.mjs';

function validateMatrix(matrix, name) {
  if (!Array.isArray(matrix) || matrix.length === 0) throw new RangeError(`${name} must be a non-empty 2-D array`);
  assertFiniteNumbers(matrix, name);
  const width = Array.isArray(matrix[0]) ? matrix[0].length : -1;
  if (width <= 0) throw new RangeError(`${name} must have at least one column`);
  for (let i = 0; i < matrix.length; i += 1) {
    if (!Array.isArray(matrix[i]) || matrix[i].length !== width) {
      throw new RangeError(`${name} must have rectangular rows`);
    }
  }
  return { rows: matrix.length, cols: width };
}

function validateQueryOffset(queryOffset) {
  if (!Number.isInteger(queryOffset) || queryOffset < 0) {
    throw new RangeError('queryOffset must be a non-negative integer');
  }
  return queryOffset;
}

/**
 * Full causal scaled dot-product attention (or cached attention with S cached
 * rows). Returns output [Tq, dv], weights [Tq, S], rawScores [Tq, S] (scaled
 * dot products before masking), and the key count read.
 *
 * @param {number[][]} q
 * @param {number[][]} k
 * @param {number[][]} v
 * @param {object} [options]
 * @param {number[][]|null} [options.mask] additive [Tq, S] mask (0 / -Infinity)
 * @param {number} [options.queryOffset=0]
 */
export function causalAttention(q, k, v, { mask = null, queryOffset = 0 } = {}) {
  const qShape = validateMatrix(q, 'q');
  const kShape = validateMatrix(k, 'k');
  const vShape = validateMatrix(v, 'v');
  const offset = validateQueryOffset(queryOffset);
  const Tq = qShape.rows;
  const d = qShape.cols;
  const S = kShape.rows;
  if (kShape.cols !== d) throw new RangeError(`k must have the same feature width as q (${kShape.cols} vs ${d})`);
  if (vShape.rows !== S) throw new RangeError(`v must have ${S} rows to match k`);
  if (S < offset + Tq) {
    throw new RangeError(`need S >= queryOffset + Tq (${S} < ${offset} + ${Tq})`);
  }
  if (mask !== null && mask !== undefined) {
    assertAdditiveMask(mask, [Tq, S], 'mask');
  }

  const scale = Math.sqrt(d);
  const rawScores = Array.from({ length: Tq }, () => new Array(S).fill(0));
  const weights = Array.from({ length: Tq }, () => new Array(S).fill(0));
  const output = Array.from({ length: Tq }, () => new Array(vShape.cols).fill(0));

  for (let i = 0; i < Tq; i += 1) {
    const query = q[i];
    for (let j = 0; j < S; j += 1) {
      const key = k[j];
      let dot = 0;
      for (let c = 0; c < d; c += 1) dot += query[c] * key[c];
      const score = dot / scale;
      if (!Number.isFinite(score)) {
        throw new RangeError(`attention score overflowed to ${score} at (${i}, ${j}); scale or clip inputs (overflow is not a mask)`);
      }
      rawScores[i][j] = score;
    }
    const maskedScores = new Array(S);
    for (let j = 0; j < S; j += 1) {
      const causalVisible = j <= offset + i;
      const paddingVisible = mask === null || mask === undefined ? true : mask[i][j] === 0;
      maskedScores[j] = causalVisible && paddingVisible ? rawScores[i][j] : -Infinity;
    }
    const rowWeights = softmax(maskedScores); // throws on a fully masked row
    weights[i] = rowWeights;
    for (let c = 0; c < vShape.cols; c += 1) {
      let total = 0;
      for (let j = 0; j < S; j += 1) total += rowWeights[j] * v[j][c];
      output[i][c] = total;
    }
  }

  return { output, weights, rawScores, keyCount: S };
}

/** Create an empty single-head KV cache with feature widths d (keys) and dv (values). */
export function createKvCache({ d, dv }) {
  if (!Number.isInteger(d) || d < 1) throw new RangeError('d must be a positive integer');
  if (!Number.isInteger(dv) || dv < 1) throw new RangeError('dv must be a positive integer');
  return { d, dv, keys: [], values: [], length: 0 };
}

/**
 * Append kNew [n, d] and vNew [n, dv] rows to a KV cache. Returns a new cache
 * (functional update); the old cache and caller arrays are not mutated.
 */
export function appendKv(cache, kNew, vNew) {
  if (!cache || typeof cache !== 'object') throw new TypeError('cache must be a KV cache object');
  if (!Number.isInteger(cache.d) || !Number.isInteger(cache.dv)) throw new TypeError('cache must have integer d and dv');
  validateMatrix(kNew, 'kNew');
  validateMatrix(vNew, 'vNew');
  const n = kNew.length;
  if (kNew[0].length !== cache.d) throw new RangeError(`kNew rows must have width ${cache.d}`);
  if (vNew.length !== n) throw new RangeError(`vNew must have ${n} rows to match kNew`);
  if (vNew[0].length !== cache.dv) throw new RangeError(`vNew rows must have width ${cache.dv}`);
  return {
    d: cache.d,
    dv: cache.dv,
    keys: [...cache.keys, ...kNew.map((row) => [...row])],
    values: [...cache.values, ...vNew.map((row) => [...row])],
    length: cache.length + n,
  };
}

/**
 * Causal attention for new query rows against cached K/V. `keyCount` is the
 * number of cached rows read; no past key is recomputed.
 */
export function attentionWithCache(q, cache, { queryOffset = 0, mask = null } = {}) {
  if (!cache || !Array.isArray(cache.keys) || !Array.isArray(cache.values)) {
    throw new TypeError('cache must come from createKvCache/appendKv');
  }
  if (cache.keys.length === 0) throw new RangeError('cache is empty; prefill or append K/V before attending');
  if (cache.keys.length !== cache.values.length || cache.length !== cache.keys.length) {
    throw new RangeError('cache is inconsistent: keys, values, and length must match');
  }
  const result = causalAttention(q, cache.keys, cache.values, { queryOffset, mask });
  return { ...result, keyCount: cache.length, cacheLength: cache.length };
}

export { causalMask };
