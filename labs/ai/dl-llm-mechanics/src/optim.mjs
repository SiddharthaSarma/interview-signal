// Deterministic optimizer updates (SGD, SGD with momentum, Adam) for parameter
// trees. Every function is functional: inputs are never mutated; new parameter
// and state trees are returned.
//
// `adamStep` implements bias-corrected Adam exactly:
//   t <- t + 1
//   m <- beta1*m + (1-beta1)*g        v <- beta2*v + (1-beta2)*g^2
//   mHat = m / (1 - beta1^t)          vHat = v / (1 - beta2^t)
//   param <- param - lr * mHat / (sqrt(vHat) + eps)
// At step 1 with zero-initialized m, v: mHat = g and vHat = g^2, so the update
// is ~ lr * g / (|g| + eps) = ~lr*sign(g) for |g| >> eps: every parameter moves
// by about the learning rate regardless of gradient magnitude. Omitting bias
// correction (broken.mjs) instead uses m/sqrt(v) = (1-beta1)*g / ((1-beta2)^0.5*|g|)
// = 0.1/sqrt(0.001)*sign(g) ~= 3.162*sign(g) on step 1, so parameters jump
// ~3.16x further. KNOWN_ANSWERS.md works the step-1/step-2 arithmetic.
//
// `trainMlpSgd` ties gradients and optimizer together: full-batch gradient
// descent on the toy MLP, returning the loss history. This is the "one optimizer
// update" exercise at scale: a known-answer first step plus a small training
// curve.

import { mlpGradients, mlpLoss } from './gradient.mjs';
import { assertSameTree, isPlainObject, mapTree, zipTree, zerosLike } from './tree.mjs';

/** Leaf-wise combine of three same-shaped numeric trees (arrays and/or objects). */
function zipThree(a, b, c, fn, path = []) {
  if (Array.isArray(a) || Array.isArray(b) || Array.isArray(c)) {
    if (!Array.isArray(a) || !Array.isArray(b) || !Array.isArray(c)) {
      throw new RangeError(`tree shape mismatch at [${path.join(',')}]`);
    }
    if (a.length !== b.length || a.length !== c.length) {
      throw new RangeError(`tree shape mismatch at [${path.join(',')}]`);
    }
    return a.map((entry, index) => zipThree(entry, b[index], c[index], fn, [...path, index]));
  }
  if (isPlainObject(a) || isPlainObject(b) || isPlainObject(c)) {
    if (!isPlainObject(a) || !isPlainObject(b) || !isPlainObject(c)) {
      throw new RangeError(`tree shape mismatch at [${path.join(',')}]`);
    }
    const keys = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    const keysC = Object.keys(c).sort();
    if (keys.join(',') !== keysB.join(',') || keys.join(',') !== keysC.join(',')) {
      throw new RangeError(`tree shape mismatch at [${path.join(',')}]: keys differ`);
    }
    const out = {};
    for (const key of keys) out[key] = zipThree(a[key], b[key], c[key], fn, [...path, key]);
    return out;
  }
  if (typeof a !== 'number' || typeof b !== 'number' || typeof c !== 'number') {
    throw new TypeError(`tree leaves must be finite numbers at [${path.join(',')}]`);
  }
  return fn(a, b, c, path);
}

function validateTree(tree, name) {
  if (!Array.isArray(tree) && !isPlainObject(tree)) throw new TypeError(`${name} must be a numeric tree (array or object)`);
  mapTree(tree, (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${name} must contain only finite numbers`);
    return value;
  });
  return tree;
}

function validateLearningRate(learningRate) {
  if (typeof learningRate !== 'number' || !Number.isFinite(learningRate) || learningRate <= 0) {
    throw new RangeError('learningRate must be a positive finite number');
  }
  return learningRate;
}

/** One plain SGD step: param <- param - lr * grad. */
export function sgdStep(params, grads, { learningRate }) {
  validateTree(params, 'params');
  validateTree(grads, 'grads');
  validateLearningRate(learningRate);
  assertSameTree(params, grads, 'params/grads');
  return zipTree(params, grads, (p, g) => p - learningRate * g);
}

/** One SGD-with-momentum step (velocity state initialized to zeros). */
export function sgdMomentumStep(params, grads, velocity, { learningRate, momentum = 0.9 }) {
  validateTree(params, 'params');
  validateTree(grads, 'grads');
  validateTree(velocity, 'velocity');
  validateLearningRate(learningRate);
  if (typeof momentum !== 'number' || !Number.isFinite(momentum) || momentum < 0 || momentum >= 1) {
    throw new RangeError('momentum must be in [0, 1)');
  }
  assertSameTree(params, velocity, 'params/velocity');
  assertSameTree(params, grads, 'params/grads');
  const nextVelocity = zipTree(velocity, grads, (v, g) => momentum * v + g);
  const nextParams = zipTree(params, nextVelocity, (p, v) => p - learningRate * v);
  return { params: nextParams, velocity: nextVelocity };
}

/** Initial Adam state: t=0 and zero m/v trees shaped like params. */
export function createAdamState(params) {
  validateTree(params, 'params');
  return { t: 0, m: zerosLike(params), v: zerosLike(params) };
}

function validateAdamOptions({ learningRate = 0.1, beta1 = 0.9, beta2 = 0.999, epsilon = 1e-8 } = {}) {
  validateLearningRate(learningRate);
  if (typeof beta1 !== 'number' || !Number.isFinite(beta1) || beta1 < 0 || beta1 >= 1) {
    throw new RangeError('beta1 must be in [0, 1)');
  }
  if (typeof beta2 !== 'number' || !Number.isFinite(beta2) || beta2 < 0 || beta2 >= 1) {
    throw new RangeError('beta2 must be in [0, 1)');
  }
  if (typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError('epsilon must be > 0');
  }
  return { learningRate, beta1, beta2, epsilon };
}

/**
 * One bias-corrected Adam step. Returns {params, state} where state is
 * {t, m, v}; inputs and prior state are not mutated.
 */
export function adamStep(params, grads, state, options = {}) {
  validateTree(params, 'params');
  validateTree(grads, 'grads');
  const { learningRate, beta1, beta2, epsilon } = validateAdamOptions(options);
  if (!state || !Number.isInteger(state.t) || state.t < 0) throw new TypeError('state must have a non-negative integer t');
  validateTree(state.m, 'state.m');
  validateTree(state.v, 'state.v');
  assertSameTree(params, grads, 'params/grads');
  assertSameTree(params, state.m, 'params/state.m');
  assertSameTree(params, state.v, 'params/state.v');
  const t = state.t + 1;
  const bias1 = 1 - beta1 ** t;
  const bias2 = 1 - beta2 ** t;
  const nextM = zipTree(state.m, grads, (m, g) => beta1 * m + (1 - beta1) * g);
  const nextV = zipTree(state.v, grads, (v, g) => beta2 * v + (1 - beta2) * g * g);
  const nextParams = zipThree(params, nextM, nextV, (p, m, v, path) => {
    if (typeof p !== 'number' || typeof m !== 'number' || typeof v !== 'number') {
      throw new TypeError(`adamStep: non-numeric leaf at [${path.join(',')}]`);
    }
    const mHat = m / bias1;
    const vHat = v / bias2;
    return p - (learningRate * mHat) / (Math.sqrt(vHat) + epsilon);
  });
  return { params: nextParams, state: { t, m: nextM, v: nextV } };
}

/**
 * Full-batch gradient descent on the toy tanh MLP. Returns the trained params,
 * initial/final loss, and the per-step loss history (length steps + 1).
 */
export function trainMlpSgd({ params, X, y, steps, learningRate }) {
  if (!Number.isInteger(steps) || steps < 1) throw new RangeError('steps must be a positive integer');
  validateLearningRate(learningRate);
  const lossHistory = [mlpLoss(params, X, y)];
  let current = params;
  for (let step = 0; step < steps; step += 1) {
    const grads = mlpGradients(current, X, y);
    current = sgdStep(current, grads, { learningRate });
    lossHistory.push(mlpLoss(current, X, y));
  }
  return {
    params: current,
    steps,
    learningRate,
    initialLoss: lossHistory[0],
    finalLoss: lossHistory[lossHistory.length - 1],
    lossHistory,
  };
}

export { zerosLike };
