import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { softmax, softmaxRows, logSumExp, logSoftmax } from '../src/softmax.mjs';
import { naiveSoftmax } from '../src/broken.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/softmax-cases.json', import.meta.url), 'utf8'));
const decode = (value) => (value === null ? -Infinity : Array.isArray(value) ? value.map(decode) : value);
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};

function referenceSoftmax(logits) {
  const max = Math.max(...logits);
  let sum = 0;
  const exps = logits.map((value) => {
    const valueExp = value === -Infinity ? 0 : Math.exp(value - max);
    sum += valueExp;
    return valueExp;
  });
  return exps.map((value) => value / sum);
}

test('softmax fixture cases match rounded expectations, an independent reference, and sum to 1', () => {
  for (const entry of fixture.cases) {
    const input = decode(entry.input);
    const actual = softmax(input);
    assert.equal(actual.length, input.length, entry.name);
    actual.forEach((value, i) => {
      close(value, entry.expected[i], 1e-9, `${entry.name}[${i}]`);
      const ref = referenceSoftmax(input);
      close(value, ref[i], 1e-12, `${entry.name} reference[${i}]`);
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, `${entry.name}: finite probability`);
      if (input[i] === -Infinity) assert.equal(value, 0, `${entry.name}: masked entry is exactly 0`);
    });
    close(actual.reduce((sum, value) => sum + value, 0), 1, 1e-12, `${entry.name} sum`);
  }
});

test('shift invariance: adding a constant to finite logits does not change softmax', () => {
  const base = [0.2, -0.4, 1.1, 0.0];
  const shifted = base.map((value) => value + 1000);
  const a = softmax(base);
  const b = softmax(shifted);
  for (let i = 0; i < base.length; i += 1) close(b[i], a[i], 1e-12, `shifted[${i}]`);
  // Also true across a wide positive/negative shift where naive exp would overflow.
  const huge = softmax([1000, 1001, 999]);
  for (const value of huge) assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
  close(huge[0] + huge[1] + huge[2], 1, 1e-12);
  close(huge[1], Math.E / (1 + Math.E + Math.exp(-1)), 1e-12);
});

test('stable softmax handles extreme inputs where naive exp softmax returns NaN', () => {
  for (const logits of [[1000, 1001], [-1000, -1001], [2000, 2000], [-2000, -1999]]) {
    const stable = softmax(logits);
    assert.ok(stable.every((value) => Number.isFinite(value)), `stable finite for ${logits}`);
    close(stable.reduce((sum, value) => sum + value, 0), 1, 1e-12);
    const naive = naiveSoftmax(logits);
    assert.ok(naive.some((value) => Number.isNaN(value)), `naive softmax should produce NaN for ${logits}: ${naive}`);
  }
  // All--Infinity row: naive returns NaNs; stable raises.
  assert.ok(naiveSoftmax([-Infinity, -Infinity]).some((value) => Number.isNaN(value)));
  assert.throws(() => softmax([-Infinity, -Infinity]), /at least one finite logit/);
});

test('softmax masks with -Infinity and rejects invalid logits', () => {
  assert.deepEqual(softmax([0, -Infinity, 0]), [0.5, 0, 0.5]);
  assert.deepEqual(softmax([-Infinity, 0, -Infinity]), [0, 1, 0]);
  assert.throws(() => softmax([-Infinity, -Infinity]), /at least one finite logit/);
  assert.throws(() => softmax([]), /non-empty/);
  assert.throws(() => softmax([NaN, 0]), /finite or -Infinity/);
  assert.throws(() => softmax([Infinity, 0]), /finite or -Infinity/);
  assert.throws(() => softmax([1, '2']), /must be a number/);
  assert.throws(() => softmax('abc'), /must be an array/);
  assert.throws(() => softmax(null), /must be an array/);
});

test('logSumExp and logSoftmax are stable and consistent with softmax', () => {
  close(logSumExp([0, 0]), Math.log(2), 1e-15);
  close(logSumExp([1, 2, 3]), Math.log(Math.exp(1) + Math.exp(2) + Math.exp(3)), 1e-12);
  close(logSumExp([1000, 1001]), 1001 + Math.log(1 + Math.exp(-1)), 1e-12);
  assert.ok(Number.isFinite(logSumExp([-1000, -1001])));
  const ls = logSoftmax([0, -Infinity, 0]);
  close(ls[0], -Math.log(2), 1e-15);
  assert.equal(ls[1], -Infinity);
  close(ls[2], -Math.log(2), 1e-15);
  const probs = softmax([0, -Infinity, 0]);
  for (let i = 0; i < probs.length; i += 1) {
    if (probs[i] === 0) assert.equal(ls[i], -Infinity);
    else close(Math.exp(ls[i]), probs[i], 1e-15, `exp(logSoftmax)[${i}]`);
  }
  assert.throws(() => logSumExp([-Infinity]), /at least one finite logit/);
  assert.throws(() => logSoftmax([NaN]), /finite or -Infinity/);
});

test('softmaxRows runs row-wise on a rectangular 2-D matrix and validates shape', () => {
  const rows = softmaxRows([[0, 0], [1000, 1001], [0, -Infinity]]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], [0.5, 0.5]);
  close(rows[1][0], 1 / (1 + Math.E), 1e-12);
  close(rows[1][1], Math.E / (1 + Math.E), 1e-12);
  assert.deepEqual(rows[2], [1, 0]);
  for (const row of rows) close(row.reduce((sum, value) => sum + value, 0), 1, 1e-12);
  assert.throws(() => softmaxRows([]), /non-empty 2-D/);
  assert.throws(() => softmaxRows(null), /non-empty 2-D/);
  assert.throws(() => softmaxRows([[1, 2], [3]]), /rectangular/);
  assert.throws(() => softmaxRows([[1, 2], [-Infinity, -Infinity]]), /at least one finite logit/);
});
