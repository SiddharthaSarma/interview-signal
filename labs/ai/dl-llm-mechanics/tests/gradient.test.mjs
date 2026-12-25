import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  mlpForwardOne,
  mlpForward,
  mlpLoss,
  mlpGradients,
  numericalGradient,
  gradientCheck,
  compareGradients,
  validateMlpParams,
} from '../src/gradient.mjs';
import { trainMlpSgd } from '../src/optim.mjs';
import { brokenGradients } from '../src/broken.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/gradient-cases.json', import.meta.url), 'utf8'));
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
const closeTree = (actual, expected, tolerance = 1e-9, prefix = 'tree') => {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${prefix} should be an array`);
    assert.equal(actual.length, expected.length, `${prefix} length`);
    expected.forEach((value, i) => closeTree(actual[i], value, tolerance, `${prefix}[${i}]`));
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${prefix} keys`);
    for (const key of Object.keys(expected)) closeTree(actual[key], expected[key], tolerance, `${prefix}.${key}`);
    return;
  }
  close(actual, expected, tolerance, prefix);
};

test('hand-worked single-sample forward pass matches the derivation and fixture', () => {
  const hand = fixture.handOneSample;
  const forward = mlpForward(hand.params, hand.X, hand.y);
  // tanh([-0.2, -0.45]) = [-0.197375320225, -0.42189900525]; logits [-0.05649776, 0.01290536].
  close(forward.hidden[0][0], Math.tanh(-0.2), 1e-12);
  close(forward.hidden[0][1], Math.tanh(-0.45), 1e-12);
  closeMatrix(forward.hidden, [hand.expected.hidden], 1e-9, 'hidden');
  closeMatrix(forward.logits, [hand.expected.logits], 1e-9, 'logits');
  closeMatrix(forward.probs, [hand.expected.probs], 1e-9, 'probs');
  close(forward.loss, hand.expected.loss, 1e-9, 'loss');
  const one = mlpForwardOne(hand.params, hand.X[0]);
  assert.deepEqual(one.logits, forward.logits[0]);
  assert.deepEqual(one.hidden, forward.hidden[0]);
  // Loss = -log(p(y=0)) = -log(0.482656...) = 0.7284507...
  close(forward.loss, -Math.log(forward.probs[0][0]), 1e-12);
});

test('hand-worked analytic gradients match the fixture and backprop identities', () => {
  const hand = fixture.handOneSample;
  const grads = mlpGradients(hand.params, hand.X, hand.y);
  closeTree(grads, hand.expected.grads, 1e-9, 'grads');
  // b2 gradient = probs - onehot([p0-1, p1]).
  close(grads.b2[0], hand.expected.probs[0] - 1, 1e-12);
  close(grads.b2[1], hand.expected.probs[1], 1e-12);
  // W2 gradient = hidden^T * dlogits.
  const hidden = [Math.tanh(-0.2), Math.tanh(-0.45)];
  close(grads.W2[0][0], hidden[0] * (hand.expected.probs[0] - 1), 1e-12);
  close(grads.W2[1][1], hidden[1] * hand.expected.probs[1], 1e-12);
  // Gradient shapes mirror parameter shapes.
  assert.deepEqual(Object.keys(grads).sort(), ['W1', 'W2', 'b1', 'b2']);
  assert.equal(grads.W1.length, 2);
  assert.equal(grads.W1[0].length, 2);
});

test('gradientCheck passes for the hand sample with central-difference errors far below tolerance', () => {
  const hand = fixture.handOneSample;
  const check = gradientCheck({ params: hand.params, X: hand.X, y: hand.y });
  assert.equal(check.passed, true);
  assert.equal(check.leavesChecked, 12, '2x2 W1 + 2 b1 + 2x2 W2 + 2 b2 = 12 leaves');
  assert.ok(check.maxAbsError < 1e-8, `hand maxAbsError ${check.maxAbsError}`);
  assert.ok(check.maxRelError < 1e-7, `hand maxRelError ${check.maxRelError}`);
  close(check.loss, hand.expected.loss, 1e-9);
  assert.deepEqual(check.analytic, mlpGradients(hand.params, hand.X, hand.y));
  assert.equal(check.worst.path.length >= 1, true);
  assert.ok(['W1', 'b1', 'W2', 'b2'].includes(check.worst.parameter));
});

test('batch forward pass and analytic gradients match the fixture; gradient check passes', () => {
  const batch = fixture.batch;
  const forward = mlpForward(batch.params, batch.X, batch.y);
  close(forward.loss, batch.expected.loss, 1e-9, 'batch loss');
  const grads = mlpGradients(batch.params, batch.X, batch.y);
  closeTree(grads, batch.expected.grads, 1e-9, 'batch grads');
  const check = gradientCheck({ params: batch.params, X: batch.X, y: batch.y, epsilon: batch.epsilon });
  assert.equal(check.passed, true);
  assert.equal(check.leavesChecked, 21, '2x3 W1 + 3 b1 + 3x3 W2 + 3 b2 = 21 leaves');
  assert.ok(check.maxAbsError < 1e-8, `batch maxAbsError ${check.maxAbsError}`);
  assert.ok(check.maxRelError < 1e-6, `batch maxRelError ${check.maxRelError}`);
  // Batch mean loss = average of per-sample losses.
  const perSample = batch.X.map((x, i) => mlpForward(batch.params, [x], [batch.y[i]]).loss);
  close(forward.loss, perSample.reduce((a, b) => a + b, 0) / perSample.length, 1e-15);
});

test('numericalGradient central differences work on scalar/vector/object trees and validate epsilon', () => {
  // f(x) = sum(x^3) over a 2x2 tree; gradient = 3*x^2.
  const params = [[1, 2], [3, 4]];
  const grad = numericalGradient((p) => p.flat().reduce((sum, value) => sum + value ** 3, 0), params, { epsilon: 1e-5 });
  closeMatrix(grad, [[3, 12], [27, 48]], 1e-5, 'cubic gradient');
  // Object tree: f(a,b) = a[0][0]^2 + 3*b[0]; gradient {a:[[2x]], b:[3]}.
  const objectGrad = numericalGradient((p) => p.a[0][0] ** 2 + 3 * p.b[0], { a: [[2]], b: [5] });
  closeMatrix(objectGrad.a, [[4]], 1e-6);
  close(objectGrad.b[0], 3, 1e-6);
  assert.throws(() => numericalGradient((p) => p, params, { epsilon: 0 }), /epsilon/);
  assert.throws(() => numericalGradient((p) => p, params, { epsilon: -1 }), /epsilon/);
  assert.throws(() => numericalGradient('not a function', params), /lossFn must be a function/);
  assert.throws(() => numericalGradient(() => NaN, params), /non-finite value/);
  assert.throws(() => numericalGradient((p) => p, [1, NaN]), /finite numbers|non-finite/);
});

test('brokenGradients is N times the correct gradient and fails gradientCheck-style comparison', () => {
  const batch = fixture.batch;
  const N = batch.X.length;
  const numeric = numericalGradient((p) => mlpLoss(p, batch.X, batch.y), batch.params, { epsilon: batch.epsilon });
  const broken = brokenGradients(batch.params, batch.X, batch.y);
  const correct = mlpGradients(batch.params, batch.X, batch.y);
  // For every leaf with a non-negligible gradient, broken = N * numeric (and N * correct).
  let checked = 0;
  for (const name of ['W1', 'b1', 'W2', 'b2']) {
    for (let i = 0; i < numeric[name].length; i += 1) {
      if (Array.isArray(numeric[name][i])) {
        for (let j = 0; j < numeric[name][i].length; j += 1) {
          if (Math.abs(numeric[name][i][j]) > 1e-9) {
            close(broken[name][i][j] / numeric[name][i][j], N, 1e-6, `ratio ${name}[${i}][${j}]`);
            checked += 1;
          }
        }
      }
    }
  }
  assert.ok(checked >= 15, 'checked multiple leaves');
  const comparison = compareGradients(broken, numeric, { atol: 1e-6, rtol: 1e-5 });
  assert.equal(comparison.passed, false);
  assert.ok(comparison.maxRelError > 0.5, `broken maxRelError ${comparison.maxRelError}`);
  close(comparison.maxRelError, (N - 1) / N, 1e-6, 'for analytic=N*correct and numeric=correct, relative error = (N-1)/N');
  // A single-sample batch hides the bug: N=1 means the missing mean is a no-op.
  const hand = fixture.handOneSample;
  closeTree(brokenGradients(hand.params, hand.X, hand.y), mlpGradients(hand.params, hand.X, hand.y), 1e-12, 'N=1 broken equals correct');
  const correctCheck = gradientCheck({ params: batch.params, X: batch.X, y: batch.y, epsilon: batch.epsilon });
  assert.equal(correctCheck.passed, true);
});

test('training the toy tanh MLP with SGD solves XOR and matches the pinned training curve endpoints', () => {
  const xor = fixture.xorTraining;
  const trained = trainMlpSgd({ params: xor.params, X: xor.X, y: xor.y, steps: xor.steps, learningRate: xor.learningRate });
  assert.equal(trained.steps, xor.steps);
  assert.equal(trained.lossHistory.length, xor.steps + 1);
  close(trained.initialLoss, xor.expected.initialLoss, 1e-9, 'initial loss');
  close(trained.finalLoss, xor.expected.finalLoss, 1e-9, 'final loss');
  assert.ok(trained.finalLoss < 0.02, `final loss ${trained.finalLoss} should be small`);
  assert.ok(trained.finalLoss < trained.initialLoss / 10, 'substantial loss reduction');
  close(trained.lossHistory[0], trained.initialLoss, 1e-15);
  close(trained.lossHistory[trained.steps], trained.finalLoss, 1e-15);
  // Loss occasionally rises/plateaus step-to-step (SGD), but ends far lower; no NaN anywhere.
  assert.ok(trained.lossHistory.every((value) => Number.isFinite(value) && value >= 0));
  const probs = mlpForward(trained.params, xor.X, xor.y).probs;
  const preds = probs.map((row) => row.indexOf(Math.max(...row)));
  assert.deepEqual(preds, xor.expected.predictions);
  assert.deepEqual(preds, xor.y, 'XOR predictions match labels');
  assert.ok(probs.every((row) => Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-12));
  // Determinism.
  assert.deepEqual(trainMlpSgd({ params: xor.params, X: xor.X, y: xor.y, steps: xor.steps, learningRate: xor.learningRate }), trained);
});

test('gradient/MLP APIs validate shapes, labels, and options', () => {
  const hand = fixture.handOneSample;
  assert.doesNotThrow(() => validateMlpParams(hand.params));
  assert.throws(() => validateMlpParams(null), /object with W1/);
  assert.throws(() => validateMlpParams({ ...hand.params, W2: [[0.5, -0.2], [-0.1, 0.3], [0.1, 0.2]] }), /W2 must have 2 rows/);
  assert.throws(() => validateMlpParams({ ...hand.params, b1: [0.1, -0.2, 0.3] }), /b1 must have length 2/);
  assert.throws(() => validateMlpParams({ ...hand.params, W2: [[0.5, -0.2]] }), /W2 must have 2 rows/);
  assert.throws(() => validateMlpParams({ ...hand.params, W1: [[0.2, -0.3], [0.4]] }), /W1 must be rectangular/);
  assert.throws(() => validateMlpParams({ ...hand.params, b2: [0, 0.1, 0.2] }), /b2 must have length 2/);
  assert.throws(() => mlpForward(hand.params, [[1, 2, 3]], [0]), /every X row must have 2 features/);
  assert.throws(() => mlpForward(hand.params, [[1, 2]], [0, 1]), /y must align/);
  assert.throws(() => mlpForward(hand.params, [[1, 2]], [1.5]), /integer class indices/);
  assert.throws(() => mlpForward(hand.params, [[1, 2]], [2]), /outside \[0, 2\)/);
  assert.throws(() => mlpForward(hand.params, [[1, NaN]], [0]), /finite numbers/);
  assert.throws(() => mlpForward(hand.params, [], []), /non-empty 2-D/);
  assert.throws(() => gradientCheck({ params: hand.params, X: hand.X, y: hand.y, atol: -1 }), /atol must be >= 0/);
  assert.throws(() => gradientCheck({ params: hand.params, X: hand.X, y: hand.y, rtol: -1 }), /rtol must be >= 0/);
  assert.throws(() => trainMlpSgd({ params: hand.params, X: hand.X, y: hand.y, steps: 0, learningRate: 0.1 }), /steps must be a positive integer/);
  assert.throws(() => trainMlpSgd({ params: hand.params, X: hand.X, y: hand.y, steps: 1, learningRate: 0 }), /learningRate/);
  assert.throws(() => trainMlpSgd({ params: hand.params, X: hand.X, y: hand.y, steps: 1, learningRate: -1 }), /learningRate/);
});
