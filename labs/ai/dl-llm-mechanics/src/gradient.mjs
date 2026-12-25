// Tiny tanh MLP + softmax cross-entropy with analytic and numerical gradients.
//
// Architecture (batch of N samples, input width dIn, hidden width H, C classes):
//   z1 = x W1 + b1         (W1: dIn x H, b1: H)
//   a1 = tanh(z1)          (smooth activation; derivative 1 - a1^2)
//   logits = a1 W2 + b2    (W2: H x C, b2: C)
//   p = softmax(logits); loss = mean_n(-log p_n[y_n])
// tanh is used rather than ReLU so central differences do not sit on a kink;
// the same backprop structure applies to ReLU with a different derivative.
//
// Analytic gradients (batch mean):
//   dlogits_n = (p_n - onehot(y_n)) / N
//   dW2 = a1^T dlogits; db2 = sum_n dlogits_n
//   dz1_n = (dlogits_n W2^T) * (1 - a1_n^2)
//   dW1 = X^T dz1; db1 = sum_n dz1_n
//
// Numerical gradient: central difference (f(theta+h) - f(theta-h)) / (2h) for
// every scalar parameter, with h = epsilon (default 1e-5). Central differences
// have O(h^2) truncation error and O(eps_machine/h) round-off error; with
// float64 and h=1e-5 the expected max absolute error is ~1e-9-1e-8 for this toy
// size, well under the default atol=1e-6 / rtol=1e-5.
//
// `gradientCheck` returns the per-leaf comparison, worst leaf, and a pass flag;
// `brokenGradients` in broken.mjs omits the 1/N mean and must fail this check.

import { softmax } from './softmax.mjs';
import { assertFiniteNumbers } from './tensor.mjs';
import { mapTree, leaves } from './tree.mjs';

function validateParams(params) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new TypeError('params must be an object with W1, b1, W2, b2');
  }
  const { W1, b1, W2, b2 } = params;
  for (const [name, value] of Object.entries({ W1, b1, W2, b2 })) {
    if (!Array.isArray(value)) throw new TypeError(`params.${name} must be an array`);
    assertFiniteNumbers(value, `params.${name}`);
  }
  if (W1.length === 0 || !Array.isArray(W1[0]) || W1[0].length === 0) throw new RangeError('params.W1 must be non-empty 2-D');
  const dIn = W1.length;
  const H = W1[0].length;
  for (const row of W1) {
    if (!Array.isArray(row) || row.length !== H) throw new RangeError('params.W1 must be rectangular');
  }
  if (b1.length !== H) throw new RangeError(`params.b1 must have length ${H}`);
  if (!Array.isArray(W2) || W2.length !== H) throw new RangeError(`params.W2 must have ${H} rows`);
  if (!Array.isArray(W2[0]) || W2[0].length === 0) throw new RangeError('params.W2 must have at least one class column');
  const C = W2[0].length;
  for (const row of W2) {
    if (!Array.isArray(row) || row.length !== C) throw new RangeError('params.W2 must be rectangular');
  }
  if (b2.length !== C) throw new RangeError(`params.b2 must have length ${C}`);
  return { dIn, H, C };
}

function validateBatch(X, y, { dIn, C }) {
  if (!Array.isArray(X) || X.length === 0) throw new RangeError('X must be a non-empty 2-D array');
  assertFiniteNumbers(X, 'X');
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== dIn) throw new RangeError(`every X row must have ${dIn} features`);
  }
  if (!Array.isArray(y) || y.length !== X.length) throw new RangeError(`y must align with X rows (${X.length})`);
  for (const label of y) {
    if (!Number.isInteger(label)) throw new TypeError('y must contain integer class indices');
    if (label < 0 || label >= C) throw new RangeError(`class index ${label} is outside [0, ${C})`);
  }
  return { N: X.length };
}

function stableLogSoftmaxRow(row) {
  let max = -Infinity;
  for (const value of row) if (value > max) max = value;
  let sum = 0;
  for (const value of row) sum += Math.exp(value - max);
  const logDenominator = max + Math.log(sum);
  return row.map((value) => value - logDenominator);
}

/** Forward pass for one encoded input row; returns hidden activations and logits. */
export function mlpForwardOne(params, x) {
  const { dIn, H, C } = validateParams(params);
  if (!Array.isArray(x) || x.length !== dIn) throw new RangeError(`x must have ${dIn} features`);
  assertFiniteNumbers(x, 'x');
  const z1 = new Array(H).fill(0);
  for (let h = 0; h < H; h += 1) {
    let total = params.b1[h];
    for (let i = 0; i < dIn; i += 1) total += x[i] * params.W1[i][h];
    z1[h] = total;
  }
  const hidden = z1.map((value) => Math.tanh(value));
  const logits = new Array(C).fill(0);
  for (let c = 0; c < C; c += 1) {
    let total = params.b2[c];
    for (let h = 0; h < H; h += 1) total += hidden[h] * params.W2[h][c];
    logits[c] = total;
  }
  return { z1, hidden, logits };
}

/**
 * Batch forward pass: mean softmax cross-entropy loss, per-sample probs, and
 * hidden activations. Uses the stable log-softmax path for the loss.
 */
export function mlpForward(params, X, y) {
  const shapes = validateParams(params);
  const { N } = validateBatch(X, y, shapes);
  const hidden = [];
  const logits = [];
  const probs = [];
  let loss = 0;
  for (let n = 0; n < N; n += 1) {
    const one = mlpForwardOne(params, X[n]);
    const logProbs = stableLogSoftmaxRow(one.logits);
    loss += -logProbs[y[n]];
    hidden.push(one.hidden);
    logits.push(one.logits);
    probs.push(softmax(one.logits));
  }
  return { loss: loss / N, hidden, logits, probs, N };
}

/** Mean cross-entropy loss for a batch. */
export function mlpLoss(params, X, y) {
  return mlpForward(params, X, y).loss;
}

function zeroParamTree(shapes) {
  return {
    W1: Array.from({ length: shapes.dIn }, () => new Array(shapes.H).fill(0)),
    b1: new Array(shapes.H).fill(0),
    W2: Array.from({ length: shapes.H }, () => new Array(shapes.C).fill(0)),
    b2: new Array(shapes.C).fill(0),
  };
}

/** Analytic gradients for the batch mean loss; same tree shape as params. */
export function mlpGradients(params, X, y) {
  const shapes = validateParams(params);
  const { dIn, H, C } = shapes;
  const { N } = validateBatch(X, y, shapes);
  const forward = mlpForward(params, X, y);
  const grads = zeroParamTree(shapes);
  for (let n = 0; n < N; n += 1) {
    const p = forward.probs[n];
    const a1 = forward.hidden[n];
    const dlogits = new Array(C);
    for (let c = 0; c < C; c += 1) dlogits[c] = (p[c] - (y[n] === c ? 1 : 0)) / N;
    for (let c = 0; c < C; c += 1) grads.b2[c] += dlogits[c];
    for (let h = 0; h < H; h += 1) {
      let acc = 0;
      for (let c = 0; c < C; c += 1) acc += dlogits[c] * params.W2[h][c];
      const dz = acc * (1 - a1[h] * a1[h]);
      grads.b1[h] += dz;
      for (let c = 0; c < C; c += 1) grads.W2[h][c] += a1[h] * dlogits[c];
      for (let i = 0; i < dIn; i += 1) grads.W1[i][h] += X[n][i] * dz;
    }
  }
  return grads;
}

/** Deep-copy a parameter tree (arrays and plain objects; leaves are numbers). */
function cloneTree(tree) {
  if (Array.isArray(tree)) return tree.map((entry) => cloneTree(entry));
  if (tree !== null && typeof tree === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(tree)) out[key] = cloneTree(entry);
    return out;
  }
  return tree;
}

function setAt(tree, path, value) {
  let node = tree;
  for (let i = 0; i < path.length - 1; i += 1) node = node[path[i]];
  node[path[path.length - 1]] = value;
  return tree;
}

function perturbed(params, path, value) {
  return setAt(cloneTree(params), path, value);
}

function numericTree(lossFn, params, node, path, epsilon) {
  if (Array.isArray(node)) {
    return node.map((entry, index) => numericTree(lossFn, params, entry, [...path, index], epsilon));
  }
  if (node !== null && typeof node === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(node)) out[key] = numericTree(lossFn, params, entry, [...path, key], epsilon);
    return out;
  }
  if (typeof node !== 'number' || !Number.isFinite(node)) {
    throw new TypeError(`parameter tree leaves must be finite numbers at [${path.join(',')}]`);
  }
  const lossPlus = lossFn(perturbed(params, path, node + epsilon));
  const lossMinus = lossFn(perturbed(params, path, node - epsilon));
  if (!Number.isFinite(lossPlus) || !Number.isFinite(lossMinus)) {
    throw new RangeError(`lossFn returned a non-finite value while perturbing [${path.join(',')}]`);
  }
  return (lossPlus - lossMinus) / (2 * epsilon);
}

/**
 * Central-difference numerical gradient of `lossFn(params)` for every scalar
 * leaf of `params` (array and/or plain-object tree). Returns a same-shaped tree
 * of gradient estimates.
 */
export function numericalGradient(lossFn, params, { epsilon = 1e-5 } = {}) {
  if (typeof lossFn !== 'function') throw new TypeError('lossFn must be a function');
  if (typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError('epsilon must be a positive finite number');
  }
  return numericTree(lossFn, params, params, [], epsilon);
}

const PARAMETER_NAMES = { W1: 'W1', b1: 'b1', W2: 'W2', b2: 'b2' };

function namedLeaves(tree) {
  const out = [];
  for (const [name, subtree] of Object.entries(tree)) {
    const parameter = PARAMETER_NAMES[name] ?? name;
    for (const leaf of leaves(subtree)) out.push({ name: parameter, path: leaf.path, value: leaf.value });
  }
  return out;
}

/**
 * Compare two gradient trees leaf-by-leaf. A leaf passes when
 * |analytic - numeric| <= atol + rtol * |analytic|. Returns max errors, the
 * worst leaf (by relative error), and an overall pass flag.
 */
export function compareGradients(analytic, numeric, { atol = 1e-6, rtol = 1e-5 } = {}) {
  if (typeof atol !== 'number' || !Number.isFinite(atol) || atol < 0) throw new RangeError('atol must be >= 0');
  if (typeof rtol !== 'number' || !Number.isFinite(rtol) || rtol < 0) throw new RangeError('rtol must be >= 0');
  const analyticLeaves = namedLeaves(analytic);
  const numericLeaves = namedLeaves(numeric);
  if (analyticLeaves.length !== numericLeaves.length) throw new RangeError('gradient trees have different leaf counts');
  let maxAbsError = 0;
  let maxRelError = 0;
  let worst = null;
  let passed = true;
  for (let i = 0; i < analyticLeaves.length; i += 1) {
    const a = analyticLeaves[i];
    const n = numericLeaves[i];
    if (a.name !== n.name || a.path.length !== n.path.length || a.path.some((value, index) => value !== n.path[index])) {
      throw new Error('analytic/numeric gradient leaf order mismatch');
    }
    const absError = Math.abs(a.value - n.value);
    const denom = Math.max(1e-8, Math.abs(a.value), Math.abs(n.value));
    const relError = absError / denom;
    if (absError > atol + rtol * Math.abs(a.value)) passed = false;
    if (absError > maxAbsError) maxAbsError = absError;
    if (relError > maxRelError) maxRelError = relError;
    if (worst === null || relError > worst.relError) {
      worst = { parameter: a.name, path: a.path, analytic: a.value, numeric: n.value, absError, relError };
    }
  }
  return { leavesChecked: analyticLeaves.length, maxAbsError, maxRelError, worst, passed, atol, rtol };
}

/**
 * Compare analytic and central-difference gradients for the tiny MLP.
 *
 * @param {object} args
 * @param {object} args.params
 * @param {number[][]} args.X
 * @param {number[]} args.y
 * @param {number} [args.epsilon=1e-5]
 * @param {number} [args.atol=1e-6]
 * @param {number} [args.rtol=1e-5]
 * @returns {object} diagnostics, including per-leaf max errors and a pass flag
 */
export function gradientCheck({ params, X, y, epsilon = 1e-5, atol = 1e-6, rtol = 1e-5 }) {
  const shapes = validateParams(params);
  validateBatch(X, y, shapes);
  const analytic = mlpGradients(params, X, y);
  const numeric = numericalGradient((candidate) => mlpLoss(candidate, X, y), params, { epsilon });
  const comparison = compareGradients(analytic, numeric, { atol, rtol });
  return {
    loss: mlpLoss(params, X, y),
    epsilon,
    atol,
    rtol,
    leavesChecked: comparison.leavesChecked,
    maxAbsError: comparison.maxAbsError,
    maxRelError: comparison.maxRelError,
    worst: comparison.worst,
    passed: comparison.passed,
    analytic,
    numeric,
  };
}

export { validateParams as validateMlpParams };
