import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fitLogisticRegression,
  predictScore as predictLogisticScore,
  predictScores as predictLogisticScores,
  logisticCoefficients,
} from '../src/models/logistic.mjs';
import {
  fitGbdt,
  predictScore as predictGbdtScore,
  predictScores as predictGbdtScores,
  gbdtStructure,
} from '../src/models/gbdt.mjs';
import { sigmoid, logit, binaryLogLoss, clamp } from '../src/numeric.mjs';
import { close } from './helpers.mjs';

test('numeric helpers: stable sigmoid/logit, log loss clipping, clamp', () => {
  assert.equal(sigmoid(0), 0.5);
  assert.equal(sigmoid(1000), 1);
  assert.equal(sigmoid(-1000), 0);
  close(sigmoid(1), 1 / (1 + Math.exp(-1)), 1e-15);
  close(sigmoid(-1), 1 / (1 + Math.exp(1)), 1e-15);
  for (const z of [-50, -3, -0.2, 0, 0.2, 3, 50]) {
    const p = sigmoid(z);
    close(sigmoid(-z), 1 - p, 1e-12, `sigmoid symmetry at ${z}`);
  }
  close(logit(sigmoid(2)), 2, 1e-12);
  close(logit(0.5), 0, 1e-15);
  assert.throws(() => logit(NaN), /finite probability/);
  // Log loss clips p away from 0/1 to avoid log(0): log(1e-12) ~= 27.63 for a confident miss.
  close(binaryLogLoss([1, 0], [1, 0]), 0, 1e-12);
  close(binaryLogLoss([1], [0.5]), -Math.log(0.5), 1e-12);
  close(binaryLogLoss([1], [0]), -Math.log(1e-12), 1e-12);
  close(binaryLogLoss([0], [1]), -Math.log(1 - (1 - 1e-12)), 1e-12);
  assert.throws(() => binaryLogLoss([1], [0.5, 0.5]), /aligned/);
  assert.equal(clamp(5, 0, 1), 1);
  assert.equal(clamp(-5, 0, 1), 0);
  assert.equal(clamp(0.5, 0, 1), 0.5);
});

test('logistic regression recovers a separable 1-D toy problem and converges deterministically', () => {
  const X = [[-2], [-1], [1], [2]];
  const y = [0, 0, 1, 1];
  const options = { l2: 0.01, learningRate: 0.3, maxIterations: 3000, tolerance: 1e-8 };
  const model = fitLogisticRegression(X, y, options);
  assert.equal(model.kind, 'logistic-regression');
  assert.equal(model.optimizer.converged, true);
  assert.ok(model.optimizer.iterations > 0 && model.optimizer.iterations <= options.maxIterations);
  assert.ok(model.optimizer.finalMaxAbsGradient <= options.tolerance);
  assert.ok(model.weights[0] > 0, 'weight sign: higher feature -> higher escalation probability');
  assert.ok(Math.abs(model.bias) < 0.05, 'symmetric data gives a near-zero bias');
  const scores = predictLogisticScores(model, X);
  assert.deepEqual(scores.map((score) => (score >= 0.5 ? 1 : 0)), y);
  assert.ok(scores[0] < scores[1] && scores[1] < scores[2] && scores[2] < scores[3], 'score ordering follows x');
  close(model.trainLogLoss, binaryLogLoss(y, scores), 1e-12);
  close(model.trainObjective, model.trainLogLoss + 0.5 * options.l2 * model.weights[0] ** 2, 1e-12);
  // Deterministic: a second fit yields identical parameters and diagnostics.
  const again = fitLogisticRegression(X, y, options);
  assert.deepEqual(again, model);
  // predictScore agrees with predictScores and validates width.
  close(predictLogisticScore(model, [3]), predictLogisticScores(model, [[3]])[0], 1e-15);
  assert.throws(() => predictLogisticScore(model, [1, 2]), /must have 1 features/);
  assert.throws(() => predictLogisticScores(model, [[1, 2]]), /must have 1 features/);
  assert.throws(() => predictLogisticScore(model, 'x'), /must have 1 features/);
});

test('L2 penalty shrinks coefficients (same separable toy, stable optimizers)', () => {
  const X = [[-2], [-1], [1], [2]];
  const y = [0, 0, 1, 1];
  const weak = fitLogisticRegression(X, y, { l2: 0.01, learningRate: 0.3, maxIterations: 3000, tolerance: 1e-8 });
  const strong = fitLogisticRegression(X, y, { l2: 2, learningRate: 0.3, maxIterations: 3000, tolerance: 1e-8 });
  assert.ok(weak.optimizer.converged && strong.optimizer.converged);
  assert.ok(weak.weights[0] > 0 && strong.weights[0] > 0);
  assert.ok(strong.weights[0] < weak.weights[0], 'stronger L2 shrinks the weight');
  assert.ok(strong.trainLogLoss > weak.trainLogLoss, 'stronger regularization fits train less tightly');
  // Train accuracy still holds for both models.
  for (const model of [weak, strong]) {
    assert.deepEqual(predictLogisticScores(model, X).map((score) => (score >= 0.5 ? 1 : 0)), y);
  }
});

test('logistic regression validates training data and options, and detects divergence', () => {
  assert.throws(() => fitLogisticRegression([], [], {}), /non-empty|must align/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 0]), /both classes/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [1, 1]), /both classes/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 1, 1]), /align/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 2]), /binary 0\/1/);
  assert.throws(() => fitLogisticRegression([[1, NaN], [2, 3]], [0, 1]), /finite/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 1], { l2: -1 }), /l2 must be >= 0/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 1], { learningRate: 0 }), /learningRate must be > 0/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 1], { maxIterations: 0 }), /positive integer/);
  assert.throws(() => fitLogisticRegression([[1], [2]], [0, 1], { tolerance: 0 }), /tolerance must be > 0/);
  // An unstable learning rate / L2 combination diverges and raises rather than returning NaNs.
  assert.throws(
    () => fitLogisticRegression([[-2], [-1], [1], [2]], [0, 0, 1, 1], { l2: 10, learningRate: 0.5, maxIterations: 1000 }),
    /diverged/,
  );
  // Max-iteration cap without convergence is reported honestly (not silently called converged).
  const capped = fitLogisticRegression([[-2], [-1], [1], [2]], [0, 0, 1, 1], {
    l2: 0.01,
    learningRate: 0.3,
    maxIterations: 3,
    tolerance: 1e-12,
  });
  assert.equal(capped.optimizer.converged, false);
  assert.equal(capped.optimizer.iterations, 3);
  assert.ok(capped.optimizer.finalMaxAbsGradient > 1e-12);
});

test('logisticCoefficients aligns weights with feature names and errors on mismatch', () => {
  const model = fitLogisticRegression([[-1], [1]], [0, 1], { l2: 0.01, learningRate: 0.5, maxIterations: 500, tolerance: 1e-8 });
  const coefficients = logisticCoefficients(model, ['feature_a']);
  assert.equal(coefficients.length, 1);
  assert.equal(coefficients[0].feature, 'feature_a');
  assert.equal(coefficients[0].weight, model.weights[0]);
  assert.throws(() => logisticCoefficients(model, []), /align/);
  assert.throws(() => logisticCoefficients(model, ['a', 'b']), /align/);
});

test('GBDT learns a nonlinear AND interaction that a depth-2 tree ensemble can represent', () => {
  // 3x3 grid; positive iff both coordinates >= 1 (AND). Marginal signal exists,
  // so boosting can start; a linear model cannot separate this exactly.
  const X = [];
  const y = [];
  for (const a of [0, 1, 2]) {
    for (const b of [0, 1, 2]) {
      X.push([a, b]);
      y.push(a >= 1 && b >= 1 ? 1 : 0);
    }
  }
  const options = { rounds: 40, learningRate: 0.4, maxDepth: 2, minChildSamples: 1, l2Leaf: 0.3 };
  const model = fitGbdt(X, y, options);
  assert.equal(model.kind, 'gbdt-lite');
  assert.equal(model.trees.length, 40);
  assert.equal(model.trainRows, 9);
  close(model.trainPrevalence, 4 / 9, 1e-12);
  close(model.baseScore, Math.log(4 / 5), 1e-12);
  const scores = predictGbdtScores(model, X);
  const predictions = scores.map((score) => (score >= 0.5 ? 1 : 0));
  assert.deepEqual(predictions, y, 'learns the AND interaction');
  assert.ok(model.trainLogLoss < 0.05, `train log loss ${model.trainLogLoss} should be small`);
  // Every round used both features; depth-2 full trees have 5 nodes each.
  assert.deepEqual(model.structure.featureUsage, [40, 40]);
  assert.equal(model.structure.nodeCount, 5 * 40);
  assert.equal(model.structure.leafCount, 3 * 40, 'some depth-1 children cannot split, so each tree has 3 leaves');
  assert.equal(model.structure.featuresUsed, 2);
  assert.deepEqual(gbdtStructure(model), { nodeCount: 200, leafCount: 120, featuresUsed: 2, treeCount: 40 });
  // Deterministic.
  assert.deepEqual(fitGbdt(X, y, options), model);
  close(predictGbdtScore(model, [2, 2]), predictGbdtScores(model, [[2, 2]])[0], 1e-15);
  assert.throws(() => predictGbdtScore(model, [2]), /must have 2 features/);
  assert.throws(() => predictGbdtScores(model, [[2]]), /must have 2 features/);
  assert.throws(() => predictGbdtScore(model, 'x'), /must have 2 features/);
});

test('GBDT learns a step function with depth-1 stumps and reports structure', () => {
  const X = [[1], [2], [3], [4], [5], [6]];
  const y = [0, 0, 0, 1, 1, 1];
  const model = fitGbdt(X, y, { rounds: 20, learningRate: 0.3, maxDepth: 1, minChildSamples: 1, l2Leaf: 0.1 });
  // Depth 1 -> root + 2 leaves = 3 nodes per tree.
  assert.equal(model.structure.nodeCount, 60);
  assert.equal(model.structure.leafCount, 40);
  assert.deepEqual(model.structure.featureUsage, [20]);
  const scores = predictGbdtScores(model, X);
  assert.deepEqual(scores.map((score) => (score >= 0.5 ? 1 : 0)), y);
  assert.ok(scores[2] < 0.1 && scores[3] > 0.9, 'stumps separate the step');
  assert.ok(model.trainLogLoss < 0.2);
  // Stronger regularization / fewer rounds change the fit (not degenerate).
  const shallow = fitGbdt(X, y, { rounds: 1, learningRate: 0.1, maxDepth: 0, minChildSamples: 1, l2Leaf: 1 });
  assert.equal(shallow.structure.nodeCount, 1, 'depth 0 is a single stump (a constant leaf)');
  assert.equal(shallow.structure.leafCount, 1);
  assert.ok(shallow.trainLogLoss > model.trainLogLoss);
  assert.deepEqual(predictGbdtScores(shallow, X).map((v) => v.toFixed(6)), new Array(6).fill(predictGbdtScores(shallow, [[0]])[0].toFixed(6)));
});

test('GBDT validates data, options, and feature widths', () => {
  const X = [[0], [1], [2], [3]];
  const y = [0, 0, 1, 1];
  assert.throws(() => fitGbdt([], []), /non-empty|must align/);
  assert.throws(() => fitGbdt(X, [0, 0, 0, 0]), /both classes/);
  assert.throws(() => fitGbdt(X, [1, 1, 1, 1]), /both classes/);
  assert.throws(() => fitGbdt(X, [0, 1, 2, 1]), /binary 0\/1/);
  assert.throws(() => fitGbdt([[0], [1], [NaN], [3]], y), /finite/);
  assert.throws(() => fitGbdt(X, y, { rounds: 0 }), /rounds/);
  assert.throws(() => fitGbdt(X, y, { learningRate: -0.1 }), /learningRate/);
  assert.throws(() => fitGbdt(X, y, { maxDepth: 9 }), /maxDepth/);
  assert.throws(() => fitGbdt(X, y, { minChildSamples: 0 }), /minChildSamples/);
  assert.throws(() => fitGbdt(X, y, { l2Leaf: 0 }), /l2Leaf/);
  assert.throws(() => fitGbdt(X, y, { minGain: -1 }), /minGain/);
  // minChildSamples larger than the data prevents all splits -> constant score = base score.
  const constant = fitGbdt(X, y, { rounds: 5, learningRate: 0.3, maxDepth: 2, minChildSamples: 10, l2Leaf: 0.1 });
  assert.equal(constant.structure.nodeCount, 5);
  assert.equal(constant.structure.leafCount, 5);
  assert.deepEqual(predictGbdtScores(constant, X).map((v) => v.toFixed(12)), new Array(4).fill(sigmoid(constant.baseScore).toFixed(12)));
  assert.equal(constant.trees[0].leaf, true);
});
