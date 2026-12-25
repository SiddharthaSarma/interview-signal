// Dependency-free logistic regression for the classical-ML baseline lab.
//
// Model: p(y=1 | x) = sigmoid(b + w . x), fit by full-batch gradient descent on
// the mean binary log loss plus an L2 penalty 0.5 * l2 * ||w||^2 (bias
// unpenalized). Inputs are the design matrix produced by preprocess.mjs
// (numeric columns standardized on train, missing indicators, one-hot
// categories), so an L2 penalty treats features on comparable scales.
//
// The optimizer is deterministic: zero initialization, fixed learning rate,
// fixed iteration cap, and a gradient-norm stopping rule. No randomness. The
// returned model records convergence diagnostics so a learner can tell whether
// "the model" means "the converged optimum" or "whatever the loop reached".

import { sigmoid, binaryLogLoss } from '../numeric.mjs';
import { assertDesignMatrix } from '../preprocess.mjs';

function validateTrainingData(X, y) {
  const shape = assertDesignMatrix(X);
  if (!Array.isArray(y) || y.length !== shape.rows) {
    throw new RangeError(`y must align with X rows (${shape.rows})`);
  }
  let positives = 0;
  for (const value of y) {
    if (value !== 0 && value !== 1) throw new RangeError('y must contain binary 0/1 labels');
    positives += value;
  }
  if (positives === 0 || positives === y.length) {
    throw new RangeError('training labels must contain both classes');
  }
  return { rows: shape.rows, cols: shape.cols, positives };
}

function validateOptions({ l2 = 0.05, learningRate = 0.5, maxIterations = 5000, tolerance = 1e-7 } = {}) {
  if (typeof l2 !== 'number' || !Number.isFinite(l2) || l2 < 0) throw new RangeError('l2 must be >= 0');
  if (typeof learningRate !== 'number' || !Number.isFinite(learningRate) || learningRate <= 0) {
    throw new RangeError('learningRate must be > 0');
  }
  if (!Number.isInteger(maxIterations) || maxIterations < 1) throw new RangeError('maxIterations must be a positive integer');
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError('tolerance must be > 0');
  }
  return { l2, learningRate, maxIterations, tolerance };
}

function gradientAt(X, y, w, b, l2) {
  const n = X.length;
  const d = w.length;
  const gradW = new Array(d).fill(0);
  let gradB = 0;
  for (let i = 0; i < n; i += 1) {
    const row = X[i];
    let z = b;
    for (let j = 0; j < d; j += 1) z += w[j] * row[j];
    const error = sigmoid(z) - y[i];
    gradB += error;
    for (let j = 0; j < d; j += 1) gradW[j] += error * row[j];
  }
  let maxAbs = Math.abs(gradB / n);
  gradB /= n;
  for (let j = 0; j < d; j += 1) {
    gradW[j] = gradW[j] / n + l2 * w[j];
    maxAbs = Math.max(maxAbs, Math.abs(gradW[j]));
  }
  return { gradW, gradB, maxAbs };
}

/**
 * Fit logistic regression by deterministic full-batch gradient descent.
 *
 * @param {number[][]} X design matrix (n x d)
 * @param {number[]} y binary labels (n)
 * @param {object} [options]
 * @returns {object} model
 */
export function fitLogisticRegression(
  X,
  y,
  { l2 = 0.05, learningRate = 0.5, maxIterations = 5000, tolerance = 1e-7 } = {},
) {
  const { rows, cols, positives } = validateTrainingData(X, y);
  const options = validateOptions({ l2, learningRate, maxIterations, tolerance });
  const w = new Array(cols).fill(0);
  let b = 0;
  let iterations = 0;
  let converged = false;
  let gradient = gradientAt(X, y, w, b, options.l2);
  while (iterations < options.maxIterations && gradient.maxAbs > options.tolerance) {
    for (let j = 0; j < cols; j += 1) w[j] -= options.learningRate * gradient.gradW[j];
    b -= options.learningRate * gradient.gradB;
    iterations += 1;
    gradient = gradientAt(X, y, w, b, options.l2);
    if (!Number.isFinite(gradient.maxAbs)) {
      throw new RangeError('logistic regression training diverged (non-finite gradient); reduce learningRate or l2, or check feature scaling');
    }
    if (gradient.maxAbs <= options.tolerance) converged = true;
  }
  if (gradient.maxAbs <= options.tolerance) converged = true;

  const model = {
    kind: 'logistic-regression',
    weights: w,
    bias: b,
    featureCount: cols,
    trainRows: rows,
    trainPrevalence: positives / rows,
    options: {
      l2: options.l2,
      learningRate: options.learningRate,
      maxIterations: options.maxIterations,
      tolerance: options.tolerance,
    },
    optimizer: {
      method: 'full-batch gradient descent',
      iterations,
      converged,
      finalMaxAbsGradient: gradient.maxAbs,
      stoppingRule: 'stop when max(|gradW|, |gradB|) <= tolerance',
    },
  };
  model.trainLogLoss = binaryLogLoss(y, predictScores(model, X));
  model.trainObjective =
    model.trainLogLoss + 0.5 * options.l2 * w.reduce((sum, value) => sum + value * value, 0);
  return model;
}

/** Probability for one encoded row. */
export function predictScore(model, x) {
  if (!Array.isArray(x) || x.length !== model.weights.length) {
    throw new RangeError(`x must have ${model.weights.length} features`);
  }
  let z = model.bias;
  for (let j = 0; j < model.weights.length; j += 1) z += model.weights[j] * x[j];
  return sigmoid(z);
}

/** Probabilities for an encoded design matrix. */
export function predictScores(model, X) {
  if (!Array.isArray(X)) throw new TypeError('X must be an array of rows');
  return X.map((row) => {
    if (!Array.isArray(row) || row.length !== model.weights.length) {
      throw new RangeError(`X rows must have ${model.weights.length} features`);
    }
    let z = model.bias;
    for (let j = 0; j < model.weights.length; j += 1) z += model.weights[j] * row[j];
    return sigmoid(z);
  });
}

/** Human-readable coefficient list in feature order (for diagnostics/memo). */
export function logisticCoefficients(model, featureNames) {
  if (!Array.isArray(featureNames) || featureNames.length !== model.weights.length) {
    throw new RangeError('featureNames must align with model weights');
  }
  return featureNames.map((feature, index) => ({ feature, weight: model.weights[index] }));
}
