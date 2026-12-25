import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { softmax, attention } from '../src/softmax.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/softmax-cases.json', import.meta.url), 'utf8'));

// JSON has no -Infinity: fixtures encode masked logits/mask entries as null.
const decode = (value) => {
  if (value === null) return -Infinity;
  if (Array.isArray(value)) return value.map(decode);
  return value;
};

const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ~${expected}, got ${actual}`,
  );
};

const sum = (values) => values.reduce((total, value) => total + value, 0);

// Independent naive reference (small inputs only; no stability optimizations).
function referenceSoftmax(logits) {
  const max = Math.max(...logits);
  const exps = logits.map((value) => Math.exp(value - max));
  const total = sum(exps);
  return exps.map((value) => value / total);
}

function referenceAttention(Q, K, V, mask = null) {
  const m = Q.length;
  const d = Q[0].length;
  const n = K.length;
  const vDim = V[0].length;
  const weights = [];
  for (let i = 0; i < m; i += 1) {
    const scores = [];
    for (let j = 0; j < n; j += 1) {
      let dot = 0;
      for (let k = 0; k < d; k += 1) dot += Q[i][k] * K[j][k];
      const masked = mask !== null && mask[i][j] === -Infinity;
      scores.push(masked ? -Infinity : dot / Math.sqrt(d));
    }
    weights.push(referenceSoftmax(scores));
  }
  const output = Array.from({ length: m }, () => new Array(vDim).fill(0));
  for (let i = 0; i < m; i += 1) {
    for (let j = 0; j < vDim; j += 1) {
      for (let k = 0; k < n; k += 1) output[i][j] += weights[i][k] * V[k][j];
    }
  }
  return { output, weights };
}

test('softmax fixtures match rounded expectations and the independent naive reference', () => {
  for (const c of fixture.softmax) {
    const input = decode(c.input);
    const actual = softmax(input, { axis: c.axis });
    const expected = c.expected;

    if (c.input.length > 0 && !Array.isArray(c.input[0])) {
      assert.equal(actual.length, input.length, c.name);
      actual.forEach((p, i) => close(p, expected[i], 1e-9, `${c.name}[${i}]`));
      const ref = referenceSoftmax(input);
      actual.forEach((p, i) => close(p, ref[i], 1e-12, `${c.name} reference [${i}]`));
      close(sum(actual), 1, 1e-12, `${c.name} row sum`);
      input.forEach((logit, i) => {
        if (logit === -Infinity) assert.equal(actual[i], 0, `${c.name}: masked entry gets 0`);
        assert.ok(actual[i] >= 0 && actual[i] <= 1 && Number.isFinite(actual[i]), `${c.name}: finite probability`);
      });
    } else {
      const rows = input.length;
      const cols = input[0].length;
      assert.equal(actual.length, rows, c.name);
      assert.equal(actual[0].length, cols, c.name);
      for (let r = 0; r < rows; r += 1) {
        for (let col = 0; col < cols; col += 1) {
          close(actual[r][col], expected[r][col], 1e-9, `${c.name}[${r}][${col}]`);
        }
      }
      if (c.axis === 0) {
        for (let col = 0; col < cols; col += 1) {
          const column = input.map((row) => row[col]);
          const ref = referenceSoftmax(column);
          for (let r = 0; r < rows; r += 1) {
            close(actual[r][col], ref[r], 1e-12, `${c.name} reference[${r}][${col}]`);
            assert.ok(Number.isFinite(actual[r][col]) && actual[r][col] >= 0);
          }
          close(sum(actual.map((row) => row[col])), 1, 1e-12, `${c.name} column ${col} sum`);
        }
      } else {
        for (let r = 0; r < rows; r += 1) {
          const ref = referenceSoftmax(input[r]);
          for (let col = 0; col < cols; col += 1) {
            close(actual[r][col], ref[col], 1e-12, `${c.name} reference[${r}][${col}]`);
            assert.ok(Number.isFinite(actual[r][col]) && actual[r][col] >= 0);
          }
          close(sum(actual[r]), 1, 1e-12, `${c.name} row ${r} sum`);
        }
      }
    }
  }
});

test('softmax is shift-invariant and handles saturating and masked rows without NaN', () => {
  const plain = softmax([1, 2, 3]);
  const shifted = softmax([1001, 1002, 1003]);
  plain.forEach((p, i) => close(p, shifted[i], 1e-12, `shift invariance [${i}]`));
  close(sum(plain), 1, 1e-12);

  const saturated = softmax([1000, -1000]);
  close(saturated[0], 1, 1e-12);
  assert.equal(saturated[1], 0);

  const masked = softmax([1, -Infinity, 2]);
  assert.equal(masked[1], 0);
  close(masked[0], 1 / (1 + Math.exp(1)), 1e-12);
  close(masked[2], Math.exp(1) / (1 + Math.exp(1)), 1e-12);
  close(sum(masked), 1, 1e-12);
  assert.ok(masked.every((p) => Number.isFinite(p) && p >= 0));

  // Default axis equals explicit axis=-1.
  assert.deepEqual(softmax([1, 2, 3]), softmax([1, 2, 3], { axis: -1 }));
});

test('attention fixtures match rounded expectations, the naive reference, and shape/sum invariants', () => {
  for (const c of fixture.attention) {
    const Q = decode(c.Q);
    const K = decode(c.K);
    const V = decode(c.V);
    const mask = c.mask === null ? null : decode(c.mask);
    const actual = attention(Q, K, V, mask);
    const expected = c.expected;
    const reference = referenceAttention(Q, K, V, mask);

    assert.equal(actual.weights.length, Q.length, `${c.name}: weight rows`);
    assert.equal(actual.weights[0].length, K.length, `${c.name}: weight columns`);
    assert.equal(actual.output.length, Q.length, `${c.name}: output rows`);
    assert.equal(actual.output[0].length, V[0].length, `${c.name}: output columns`);

    for (let i = 0; i < Q.length; i += 1) {
      for (let j = 0; j < K.length; j += 1) {
        close(actual.weights[i][j], expected.weights[i][j], 1e-9, `${c.name} weight[${i}][${j}]`);
        close(actual.weights[i][j], reference.weights[i][j], 1e-12, `${c.name} reference weight[${i}][${j}]`);
        if (mask && mask[i][j] === -Infinity) {
          assert.equal(actual.weights[i][j], 0, `${c.name}: masked weight must be exactly 0`);
        }
        assert.ok(Number.isFinite(actual.weights[i][j]) && actual.weights[i][j] >= 0);
      }
      close(sum(actual.weights[i]), 1, 1e-12, `${c.name}: weight row ${i} sum`);
    }
    for (let i = 0; i < Q.length; i += 1) {
      for (let j = 0; j < V[0].length; j += 1) {
        close(actual.output[i][j], expected.output[i][j], 1e-9, `${c.name} output[${i}][${j}]`);
        close(actual.output[i][j], reference.output[i][j], 1e-12, `${c.name} reference output[${i}][${j}]`);
        assert.ok(Number.isFinite(actual.output[i][j]));
      }
    }
  }
});

test('masked attention hand-check: middle key masked -> weights [0.5, 0, 0.5], output [2, 1.5]', () => {
  const { weights, output } = attention(
    [[1, 0]],
    [[1, 0], [0, 1], [1, 1]],
    [[1, 0], [0, 2], [3, 3]],
    [[0, -Infinity, 0]],
  );
  assert.deepEqual(weights, [[0.5, 0, 0.5]]);
  assert.deepEqual(output, [[2, 1.5]]);
  assert.ok(weights.flat().every(Number.isFinite));
});

test('a fully masked row raises instead of producing NaN probabilities', () => {
  assert.throws(() => softmax([-Infinity, -Infinity]), /at least one finite score/);
  assert.throws(() => softmax([[1, 2], [-Infinity, -Infinity]]), /at least one finite score/);
  // The same row inside attention fails before softmax with a key-specific error.
  assert.throws(
    () => attention(
      [[1, 0]],
      [[1, 0], [0, 1]],
      [[1, 0], [0, 1]],
      [[-Infinity, -Infinity]],
    ),
    /every query row needs at least one valid key/,
  );
  // Only the second query is fully masked: still an error, never a NaN row.
  assert.throws(
    () => attention(
      [[1, 0], [0, 1]],
      [[1, 0], [0, 1]],
      [[1, 0], [0, 1]],
      [[0, -Infinity], [-Infinity, -Infinity]],
    ),
    /every query row needs at least one valid key/,
  );
  // Without a mask, finite inputs always produce finite, normalized rows.
  const { weights, output } = attention([[1, 0]], [[1, 0], [0, 1]], [[1, 0], [0, 1]]);
  assert.ok(weights.flat().every((p) => Number.isFinite(p) && p >= 0 && p <= 1));
  assert.ok(output.flat().every(Number.isFinite));
});

test('softmax rejects empty, all-masked, non-finite, non-numeric, and bad-shape/axis inputs', () => {
  for (const c of fixture.errors.filter((entry) => entry.fn === 'softmax')) {
    assert.throws(
      () => softmax(decode(c.input), { axis: c.axis }),
      new RegExp(c.expectedError),
      c.name,
    );
  }
  // NaN and +Infinity are not mask sentinels; JSON fixtures cannot store them.
  assert.throws(() => softmax([Number.NaN]), /finite or -Infinity/);
  assert.throws(() => softmax([Infinity]), /finite or -Infinity/);
  assert.throws(() => softmax([[1, Number.NaN]]), /finite or -Infinity/);
  assert.throws(() => softmax([[1, Infinity]]), /finite or -Infinity/);
  assert.throws(() => softmax([[1, 2], [3, Number.NaN]], { axis: 0 }), /finite or -Infinity/);
  assert.throws(() => softmax(null), /values must be an array/);
  assert.throws(() => softmax([true, false]), /numeric/);
  assert.throws(() => softmax(['1', '2']), /numeric/);
  assert.throws(() => softmax([[1, '2']]), /numeric/);
  // Integer input is accepted; computation is in float64.
  const integerInput = softmax([1, 2]);
  assert.deepEqual(integerInput, softmax([1.0, 2.0]));
  assert.deepEqual(integerInput, [0.2689414213699951, 0.7310585786300049]);
});

test('attention rejects bad shapes, invalid masks, non-finite tensors, and overflowing scores', () => {
  for (const c of fixture.errors.filter((entry) => entry.fn === 'attention')) {
    assert.throws(
      () => attention(
        decode(c.Q),
        decode(c.K),
        decode(c.V),
        c.mask === null ? null : decode(c.mask),
      ),
      new RegExp(c.expectedError),
      c.name,
    );
  }
  // Non-finite Q/K/V are rejected as invalid tensors (masking is done by mask only).
  assert.throws(() => attention([[Number.NaN, 0]], [[1, 0]], [[1, 0]]), /finite numbers/);
  assert.throws(() => attention([[1, 0]], [[Infinity, 0]], [[1, 0]]), /finite numbers/);
  assert.throws(() => attention([[1, 0]], [[1, 0]], [[1, -Infinity]]), /finite numbers/);
  // A mask with NaN is not a valid 0/-Infinity mask.
  assert.throws(() => attention([[1, 0]], [[1, 0]], [[1, 0]], [[Number.NaN]]), /mask entries must be 0 or -Infinity/);
  // Finite but enormous Q/K can overflow the dot product to +/-Infinity; that
  // must fail as a non-finite score rather than turn into NaN, a fake
  // probability, or an accidental mask sentinel.
  assert.throws(
    () => attention([[1e308, 1e308]], [[1e308, 1e308]], [[1, 0]]),
    /attention scores must be finite/,
  );
  assert.throws(
    () => attention([[1e308, 1e308]], [[-1e308, -1e308]], [[1, 0]]),
    /attention scores must be finite/,
  );
  assert.throws(
    () => attention([[1e308, 1e308]], [[1e308, 1e308]], [[1, 0]], [[0]]),
    /attention scores must be finite/,
  );
});
