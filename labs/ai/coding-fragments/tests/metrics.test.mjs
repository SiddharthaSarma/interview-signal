import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertValidConfusionMatrix,
  confusionMatrix,
  precisionRecallF1,
  summarizeMetrics,
} from '../src/metrics.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/confusion-cases.json', import.meta.url), 'utf8'));

function assertClose(actual, expected, path = 'value', tolerance = 1e-9) {
  if (typeof expected === 'number') {
    assert.equal(typeof actual, 'number', `${path} should be a number`);
    assert.ok(Number.isFinite(actual), `${path} should be finite (got ${actual})`);
    assert.ok(Math.abs(actual - expected) <= tolerance, `${path}: expected ~${expected}, got ${actual}`);
    return;
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${path} should be an array`);
    assert.equal(actual.length, expected.length, `${path} length`);
    expected.forEach((value, index) => assertClose(actual[index], value, `${path}[${index}]`, tolerance));
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    assert.ok(actual !== null && typeof actual === 'object', `${path} should be an object`);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${path} keys`);
    for (const key of Object.keys(expected)) {
      assertClose(actual[key], expected[key], `${path}.${key}`, tolerance);
    }
    return;
  }
  assert.deepEqual(actual, expected, path);
}

test('confusion matrix convention is rows=actual, columns=predicted', () => {
  // actual 0 predicted 0; actual 1 predicted 0; actual 1 predicted 1
  assert.deepEqual(confusionMatrix([0, 1, 1], [0, 0, 1], 2), [[1, 0], [1, 1]]);
});

test('pinned valid fixtures match the matrix and every metric summary', () => {
  for (const c of fixture.valid) {
    const cm = confusionMatrix(c.yTrue, c.yPred, c.nClasses);
    assert.deepEqual(cm, c.expected.matrix, `${c.name}: matrix`);
    assertClose(summarizeMetrics(cm), c.expected.summary, `${c.name}: summary`);
  }
});

test('empty input is deliberately zero, not NaN or an error (equal lengths, valid nClasses)', () => {
  const cm = confusionMatrix([], [], 3);
  assert.deepEqual(cm, [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  const summary = summarizeMetrics(cm);
  assert.deepEqual(summary.perClass.precision, [0, 0, 0]);
  assert.deepEqual(summary.perClass.recall, [0, 0, 0]);
  assert.deepEqual(summary.perClass.f1, [0, 0, 0]);
  assert.deepEqual(summary.observed, [false, false, false]);
  assert.deepEqual(summary.macro, { precision: 0, recall: 0, f1: 0 });
  assert.deepEqual(summary.weighted, { precision: 0, recall: 0, f1: 0 });
  assert.deepEqual(summary.micro, { precision: 0, recall: 0, f1: 0 });
  assert.equal(summary.accuracy, 0);
  for (const value of [
    ...summary.perClass.precision,
    ...summary.perClass.recall,
    ...summary.perClass.f1,
    summary.macro.f1,
    summary.weighted.f1,
    summary.micro.f1,
    summary.accuracy,
  ]) {
    assert.ok(Number.isFinite(value), 'empty-input metric must be finite');
    assert.ok(!Number.isNaN(value), 'empty-input metric must not be NaN');
  }
});

test('zero denominators are retained and absent classes are excluded from macro', () => {
  const cm = confusionMatrix([0, 0, 1, 1], [0, 1, 1, 1], 3);
  assert.deepEqual(cm, [[1, 1, 0], [0, 2, 0], [0, 0, 0]]);
  const summary = summarizeMetrics(cm);
  // Class 2 is absent from both yTrue and yPred: zero denominators -> 0.
  assert.deepEqual(summary.perClass.precision, [1, 2 / 3, 0]);
  assert.deepEqual(summary.perClass.recall, [0.5, 1, 0]);
  assert.deepEqual(summary.perClass.f1, [2 / 3, 0.8, 0]);
  assert.deepEqual(summary.observed, [true, true, false]);
  // Macro averages only observed classes 0 and 1.
  assertClose(summary.macro.precision, (1 + 2 / 3) / 2, 'macro precision');
  assertClose(summary.macro.recall, (0.5 + 1) / 2, 'macro recall');
  assertClose(summary.macro.f1, (2 / 3 + 0.8) / 2, 'macro f1');
  // Micro pools counts: 3 correct out of 4 examples.
  assertClose(summary.micro.f1, 3 / 4, 'micro f1');
  assertClose(summary.accuracy, 3 / 4, 'accuracy');
});

test('single-class input (nClasses=1) yields 1 for every metric', () => {
  const cm = confusionMatrix([0, 0, 0, 0], [0, 0, 0, 0], 1);
  assert.deepEqual(cm, [[4]]);
  const summary = summarizeMetrics(cm);
  assert.deepEqual(summary.perClass, { precision: [1], recall: [1], f1: [1], support: [4] });
  assert.deepEqual(summary.macro, { precision: 1, recall: 1, f1: 1 });
  assert.deepEqual(summary.weighted, { precision: 1, recall: 1, f1: 1 });
  assert.deepEqual(summary.micro, { precision: 1, recall: 1, f1: 1 });
  assert.equal(summary.accuracy, 1);
});

test('single observed class within a larger schema: macro ignores absent classes', () => {
  const cm = confusionMatrix([1, 1, 1], [1, 1, 1], 3);
  const summary = summarizeMetrics(cm);
  assert.deepEqual(summary.perClass.precision, [0, 1, 0]);
  assert.deepEqual(summary.perClass.f1, [0, 1, 0]);
  assert.deepEqual(summary.observed, [false, true, false]);
  assert.deepEqual(summary.macro, { precision: 1, recall: 1, f1: 1 });
  assert.deepEqual(summary.micro, { precision: 1, recall: 1, f1: 1 });
});

test('macro, micro, weighted, and accuracy semantics differ correctly on multiclass data', () => {
  const cm = confusionMatrix([0, 0, 0, 1, 1, 2, 2, 2, 2], [0, 0, 1, 1, 2, 2, 2, 0, 1], 3);
  assert.deepEqual(cm, [[2, 1, 0], [0, 1, 1], [1, 1, 2]]);
  const summary = summarizeMetrics(cm);
  // Hand-checkable fractions: TP=5, total=9; per-class precision [2/3, 1/3, 2/3],
  // recall [2/3, 1/2, 1/2], F1 [2/3, 2/5, 4/7].
  assert.deepEqual(summary.perClass.support, [3, 2, 4]);
  assertClose(summary.perClass.f1, [2 / 3, 2 / 5, 4 / 7], 'per-class f1');
  assertClose(summary.macro.precision, 5 / 9, 'macro precision');
  assertClose(summary.macro.recall, 5 / 9, 'macro recall');
  assertClose(summary.macro.f1, (2 / 3 + 2 / 5 + 4 / 7) / 3, 'macro f1');
  assertClose(summary.weighted.precision, 16 / 27, 'weighted precision');
  assertClose(summary.weighted.recall, 5 / 9, 'weighted recall');
  assertClose(summary.weighted.f1, (2 + 4 / 5 + 16 / 7) / 9, 'weighted f1');
  assertClose(summary.micro.f1, 5 / 9, 'micro f1');
  assertClose(summary.accuracy, 5 / 9, 'accuracy');
  // Single-label multiclass: micro precision/recall/F1 all equal accuracy.
  assert.equal(summary.micro.precision, summary.micro.recall);
  assert.equal(summary.micro.recall, summary.micro.f1);
  assert.equal(summary.micro.f1, summary.accuracy);
  // Macro (unweighted) differs from micro/accuracy on this imbalanced case.
  assert.ok(Math.abs(summary.macro.f1 - summary.micro.f1) > 1e-3);
});

test('a predicted-only class joins the macro label set; weighted ignores zero support', () => {
  const cm = confusionMatrix([0, 0], [0, 1], 2);
  assert.deepEqual(cm, [[1, 1], [0, 0]]);
  const summary = summarizeMetrics(cm);
  assert.deepEqual(summary.observed, [true, true]);
  // Class 1 has support 0 but was predicted once -> precision 0, recall defined as 0.
  assert.deepEqual(summary.perClass.precision, [1, 0]);
  assert.deepEqual(summary.perClass.recall, [0.5, 0]);
  assert.deepEqual(summary.perClass.f1, [2 / 3, 0]);
  assertClose(summary.macro.precision, 0.5, 'macro precision');
  assertClose(summary.macro.recall, 0.25, 'macro recall');
  assertClose(summary.macro.f1, 1 / 3, 'macro f1');
  assertClose(summary.weighted.precision, 1, 'weighted precision');
  assertClose(summary.weighted.recall, 0.5, 'weighted recall');
  assertClose(summary.weighted.f1, 2 / 3, 'weighted f1');
  assertClose(summary.micro.f1, 0.5, 'micro f1');
  assertClose(summary.accuracy, 0.5, 'accuracy');
});

test('mismatched lengths are rejected in both directions instead of silently ignoring unmatched labels', () => {
  assert.throws(
    () => confusionMatrix([0, 1], [0], 2),
    (error) => error instanceof RangeError && /equal length/.test(error.message) && /2 and 1/.test(error.message),
    'yPred shorter',
  );
  assert.throws(
    () => confusionMatrix([0], [0, 1], 2),
    (error) => error instanceof RangeError && /equal length/.test(error.message) && /1 and 2/.test(error.message),
    'yTrue shorter',
  );
});

test('invalid nClasses, labels, and input types are rejected with specific errors', () => {
  for (const c of fixture.errors) {
    assert.throws(
      () => confusionMatrix(c.yTrue, c.yPred, c.nClasses),
      new RegExp(c.expectedError),
      c.name,
    );
  }
});

test('precisionRecallF1 and summarizeMetrics validate their matrix input', () => {
  const invalid = [
    { cm: [], pattern: /non-empty square matrix/ },
    { cm: [[]], pattern: /non-empty square matrix/ },
    { cm: [[1, 2]], pattern: /non-empty square matrix/ },
    { cm: [[1, 0], [0]], pattern: /non-empty square matrix/ },
    { cm: [[-1]], pattern: /non-negative integers/ },
    { cm: [[0.5]], pattern: /non-negative integers/ },
    { cm: [['0']], pattern: /non-negative integers/ },
    { cm: null, pattern: /non-empty square matrix/ },
  ];
  for (const { cm, pattern } of invalid) {
    assert.throws(() => precisionRecallF1(cm), pattern);
    assert.throws(() => summarizeMetrics(cm), pattern);
    assert.throws(() => assertValidConfusionMatrix(cm), pattern);
  }
  // A square all-zero matrix is valid and keeps zero-denominator behavior.
  assert.deepEqual(precisionRecallF1([[0, 0], [0, 0]]), {
    precision: [0, 0],
    recall: [0, 0],
    f1: [0, 0],
  });
});
